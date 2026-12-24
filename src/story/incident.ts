/** 一场断线：路网只算一次，之后改假设值只重算派车。 */
import { type BaseData, loadHeadway, loadIncidentTrips, type IncidentTrip, type Read } from "../data/load";
import { type Assign, splitByWeight } from "../engine/dispatch";
import { type Closure, type Kind, splitTrips } from "../engine/network";
import { type BusBatch, makePlan, type Plan } from "../engine/plan";
import { assumedValues, incidentClosure, type IncidentId, incidentTrain } from "../engine/scenarios";
import { entryShare, nameOf, peopleOnTracks, type Pillar, pillarsOf, runTimes } from "./moment";
import { type Notice, readNotices } from "./notices";
import { STORIES, type Story } from "./stories";
import { type Chapter, chaptersOf } from "./timeline";

/** docs/FINDINGS.md 第 2 节，11 月 26 日。只算在 Kelana Jaya 线进站、又在同线出站的人。 */
export const REAL_TRIPS = { usual: 41_700, actual: 33_091 };

/** 调度员可以在面板上改的东西 */
export interface Settings {
  /** 第一批是现在手上的，后面是晚到的 */
  buses: BusBatch[];
  durationMin: number;
  busCycleMin: number;
  busSeats: number;
  cityShare: number;
  trainCapacity: number;
}

export interface Peak {
  pillars: Pillar[];
  /** 折返站占接驳需求的几成 */
  demandShare: number;
}

export interface Rival {
  name: string;
  /** 最多的时候有几人在等 */
  most: number;
  /** 时间到了还有几人在等 */
  atEnd: number;
}

export interface Dispatch {
  plan: Plan;
  /** 第一个是我们的方法 */
  rivals: Rival[];
}

type Limit = readonly [min: number, max: number];

export interface Day {
  id: IncidentId;
  story: Story;
  chapters: Chapter[];
  notices: Notice[];
  sources: readonly string[];
  closed: Closure;
  /** 断口经过的线，主要的在前 */
  lines: string[];
  /** 列车掉头的站，照资料 */
  turnbacks: string[];
  /** 平常这一刻，车上的人 */
  usual: Map<string, number>;
  /** 断线后，车上的人。用原本的假设算，改面板不会重算。 */
  aboard: Map<string, number>;
  /** 其中改搭其他线的人 */
  rerouted: Map<string, number>;
  /** 平常几分钟一班车，minute 从午夜算起。当天实际的班次不知道。 */
  headwayMin: (minute: number) => number;
  /** 接驳列车。crosses = 有没有穿过断口。 */
  shuttle: { everyMin: number; gates: string[]; crosses: boolean } | null;
  hourShare: readonly number[];
  /** 折返站占受影响各站进站人数的几成 */
  entryShare: number;
  /** 每个站的巴士开去断口里的哪一站，跟它在同一条线上 */
  mainStop: Map<string, { line: string; to: string }>;
  /** 公告里有几辆巴士；null = 找不到 */
  knownBuses: number | null;
  busNote: string;
  defaults: Settings;
  limits: { busCycleMin: Limit; cityShare: Limit; trainCapacity: Limit; busSeats: Limit };
  /** 巴士来回时间的根据 */
  cycleNote: string;
  /** 当天真实闸机比平常多或少几成。只看出事的线。 */
  change: Record<Kind, number>;
  /** 资料里完全没有的线 */
  missingLines: string[];
  peak: (s: Settings) => Peak;
  dispatch: (s: Settings) => Dispatch;
}

export async function loadDay({ net, hourShare, incidents, assumptions }: BaseData, read: Read, id: IncidentId): Promise<Day> {
  const incident = incidents.find((i) => i.id === id);
  if (!incident) throw new Error(`找不到断线 ${id}`);
  const story = STORIES[id];
  const closed = incidentClosure(net, incident);
  const lines = [...new Set(incident.closed_edges.map(([a]) => net.stations.get(a)!.line))];
  const [trips, headwayMin] = await Promise.all([loadIncidentTrips(read, id), loadHeadway(read, lines[0]!)]);
  const limit = assumptions.reroute_limit_min.value;
  const split = splitTrips(net, trips, closed, limit);
  const notices = readNotices(net, lines[0]!, incident.timeline);
  const gates = [...new Set(split.legs.map((l) => l.from))].sort();

  const train = incident.shuttle_train;
  // 5 月 28 日的接驳列车只到断口边上，不能帮忙载人过去
  const shuttle = train && { everyMin: train.every_min, gates: train.stations, crosses: train.stations.every((g) => gates.includes(g)) };
  const turnbacks = Object.values(incident.turnback);
  // 折返站不在断口边上时，人还是要在断口前的最后一站等
  const dropOffs = turnbacks.map((g) => (gates.includes(g) ? g : lastBeforeGap(net, g, gates)));

  const assumed = assumedValues(assumptions, id);
  const defaults: Settings = {
    buses: [{ count: incident.buses.count ?? 0, arrivesAt: 0 }],
    durationMin: story.durationMin,
    busCycleMin: assumed.busCycleMin,
    busSeats: assumed.busSeats,
    cityShare: assumed.cityShare,
    trainCapacity: assumptions.train_capacity_range.value[0], // 车型不明，用最小的
  };

  const planWith = (s: Settings, startMin: number, durationMin: number, buses: BusBatch[], assign?: Assign): Plan =>
    makePlan(net, {
      legs: split.legs, closed, hourShare, startMin, durationMin, buses,
      train: shuttle?.crosses ? incidentTrain(incident, s.trainCapacity) : null,
      busSeats: s.busSeats, busCycleMin: s.busCycleMin, cityShare: s.cityShare,
      stepMin: assumed.stepMin, minBusPerStation: assumed.minBusPerStation, countWaiting: true,
      ...(assign && { assign }),
    });

  const arrivals = runTimes(story.startMin, headwayMin);
  const departures = shuttle?.crosses ? runTimes(story.startMin, () => shuttle.everyMin) : [];
  const total = (list: readonly Pillar[], of: "people" | "byTrain") => list.reduce((n, p) => n + p[of], 0);
  const peak = (s: Settings): Peak => {
    const pillars = pillarsOf(net, planWith(s, story.startMin, 60, []), dropOffs, arrivals, departures);
    return { pillars, demandShare: total(pillars.filter((p) => p.turnback), "people") / total(pillars, "people") };
  };

  const entries = new Map(gates.map((g) => [g, trips.reduce((n, t) => n + (t.from === g ? t.count : 0), 0)]));
  const same = new Map(gates.map((g) => [g, 1]));
  const dispatch = (s: Settings): Dispatch => {
    const run = (assign?: Assign) => planWith(s, story.startMin, s.durationMin, s.buses, assign);
    const rival = (name: string, p: Plan): Rival => ({
      name,
      most: Math.max(...p.steps.map((x) => [...x.backlog.values()].reduce((a, b) => a + b, 0))),
      atEnd: p.backlogAtEnd,
    });
    const plan = run();
    return {
      plan,
      rivals: [
        rival("我们的方法", plan),
        rival("按进站人数派", run((_, buses) => splitByWeight(entries, buses))),
        rival("平均派", run((_, buses) => splitByWeight(same, buses))),
      ],
    };
  };

  const missingLines = [...new Set([...net.stations.values()].map((s) => s.line))].filter(
    (line) => !trips.some((t) => net.platformsAt(t.from).some((p) => net.stations.get(p)!.line === line)),
  );
  // 没有资料的线上不画人，不然像是知道
  const known = (m: Map<string, number>) =>
    new Map([...m].filter(([way]) => !missingLines.includes(net.stations.get(way.split(">")[0]!)!.line)));
  const open: Closure = new Set();
  const share = hourShare[Math.floor(story.startMin / 60)]!;
  const usualPeak = peak(defaults).pillars;
  const crossed = total(usualPeak, "byTrain") / total(usualPeak, "people");
  const onlyRerouted = trips.map((t, i) => (split.kinds[i] === "reroute" ? t : { ...t, count: 0 }));
  return {
    id,
    story,
    chapters: chaptersOf(story.chapters, notices),
    notices,
    sources: incident.sources,
    closed,
    lines,
    turnbacks,
    usual: known(peopleOnTracks(net, trips, splitTrips(net, trips, open, limit), open, share, 1)),
    aboard: known(peopleOnTracks(net, trips, split, closed, share, crossed)),
    rerouted: known(peopleOnTracks(net, onlyRerouted, split, closed, share, 0)),
    headwayMin,
    shuttle,
    hourShare,
    entryShare: entryShare(trips, dropOffs, gates),
    mainStop: new Map(gates.map((g) => [g, mainStop(net, split.legs, g)])),
    knownBuses: incident.buses.count,
    busNote: incident.buses.note,
    defaults,
    limits: {
      busCycleMin: assumptions.bus_cycle_min.range,
      cityShare: assumptions.direction_share.range,
      trainCapacity: assumptions.train_capacity_range.value,
      busSeats: [assumptions.bus_single_seats.value, assumptions.bus_double_seats.value],
    },
    cycleNote: assumptions.bus_cycle_min.by_incident[id].why,
    change: realChange(trips, split.kinds, lines),
    missingLines,
    peak,
    dispatch,
  };
}

/** 跟 reference/fair_check.py 一样：只看出事的线，不算代替出来的平常值 */
function realChange(trips: readonly IncidentTrip[], kinds: readonly Kind[], lines: readonly string[]): Record<Kind, number> {
  const usual: Record<Kind, number> = { ok: 0, reroute: 0, bridge: 0 };
  const actual: Record<Kind, number> = { ok: 0, reroute: 0, bridge: 0 };
  trips.forEach((t, i) => {
    if (t.estimated || !lines.some((l) => t.from.startsWith(l) || t.to.startsWith(l))) return;
    usual[kinds[i]!] += t.count;
    actual[kinds[i]!] += t.actual;
  });
  const change = (k: Kind) => actual[k] / usual[k] - 1;
  return { ok: change("ok"), reroute: change("reroute"), bridge: change("bridge") };
}

/** 从折返站往断口走，第一个要等接驳的站 */
function lastBeforeGap(net: BaseData["net"], from: string, gates: readonly string[]): string {
  const tree = net.tree(from);
  return gates.reduce((a, b) => (net.path(tree, b).minutes < net.path(tree, a).minutes ? b : a));
}

function mainStop(net: BaseData["net"], legs: readonly { from: string; to: string; count: number }[], gate: string) {
  const linesAt = (g: string) => net.platformsAt(g).map((p) => net.stations.get(p)!.line);
  const reachable = legs
    .filter((l) => l.from === gate)
    .sort((a, b) => b.count - a.count)
    .map(({ to }) => ({ to, line: linesAt(gate).find((l) => linesAt(to).includes(l)) }));
  const best = reachable.find((r) => r.line);
  if (!best?.line) throw new Error(`${nameOf(net, gate)} 没有同线的站可以去`);
  return { line: best.line, to: best.to };
}
