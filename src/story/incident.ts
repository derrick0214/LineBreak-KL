/** 一场断线，真实的或自己点的：路网只算一次，之后改假设值只重算派车。 */
import { type BaseData, loadHeadway, loadIncidentTrips, loadTypicalTrips, type IncidentTrip, type Read } from "../data/load";
import { type Assign, splitByWeight } from "../engine/dispatch";
import { type Closure, type Kind, type Network, type Split, splitTrips, type Trip } from "../engine/network";
import { type BusBatch, makePlan, type Plan } from "../engine/plan";
import { assumedValues, incidentClosure, type IncidentId } from "../engine/scenarios";
import { inEnglish } from "./english";
import { entryShare, nameOf, peopleOnTracks, type Pillar, pillarsOf, runTimes } from "./moment";
import { type Notice, readNotices } from "./notices";
import { qualityOf, warningsFor } from "./quality";
import { PICKING, type Section, storyForCut, tracksOf } from "./sandbox";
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
  /** 接驳列车几分钟一班；null = 没有接驳列车 */
  trainEveryMin: number | null;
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
  /** 第一个是我们的方法。没有人要接驳时是空的。 */
  rivals: Rival[];
}

type Limit = readonly [min: number, max: number];

/** X = 自己点断的 */
export type DayId = IncidentId | "X";

export interface Day {
  id: DayId;
  /** 每一场、每一段都不同，用来记住改过的数字 */
  key: string;
  story: Story;
  chapters: Chapter[];
  notices: Notice[];
  sources: readonly string[];
  closed: Closure;
  /** 断口经过的线，主要的在前 */
  lines: string[];
  /** 列车掉头的站，照资料 */
  turnbacks: string[];
  /** 三类行程，每天几人 */
  totals: Record<Kind, number>;
  /** 平常这一刻，车上的人 */
  usual: Map<string, number>;
  /** 断线后，车上的人。用原本的假设算，改面板不会重算。 */
  aboard: Map<string, number>;
  /** 其中改搭其他线的人 */
  rerouted: Map<string, number>;
  /** 平常几分钟一班车，minute 从午夜算起。当天实际的班次不知道。 */
  headwayMin: (minute: number) => number;
  /** 接驳列车走哪里。crosses = 有没有穿过断口。 */
  shuttle: { gates: string[]; crosses: boolean } | null;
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
  /** 当天真实闸机比平常多或少几成，只看出事的线。自己点断的没有真实数字。 */
  change: Record<Kind, number> | null;
  /** 资料里完全没有的线 */
  missingLines: string[];
  /** 断的那条线资料齐不齐；不齐就不能说「够了」 */
  trusted: boolean;
  /** 自己点断时，先当作手上有几辆来示范；真实断线是 null */
  example: number | null;
  peak: (s: Settings) => Peak;
  dispatch: (s: Settings) => Dispatch;
}

/** makeDay 要的东西。没写在这里的都从这些算出来。 */
interface Case {
  id: DayId;
  key: string;
  story: Story;
  trips: readonly Trip[];
  split: Split;
  closed: Closure;
  lines: string[];
  turnbacks: string[];
  notices: Notice[];
  sources: readonly string[];
  headwayMin: (minute: number) => number;
  train: { gates: string[]; everyMin: number } | null;
  knownBuses: number | null;
  busNote: string;
  busCycleMin: number;
  cycleNote: string;
  change: Day["change"];
  trusted: boolean;
  /** 平常车上的人，算过了就直接用 */
  usual?: Map<string, number>;
}

function makeDay({ net, hourShare, assumptions }: BaseData, c: Case): Day {
  const { story, split, closed, trips, train, headwayMin } = c;
  const gates = [...new Set(split.legs.map((l) => l.from))].sort();
  // 5 月 28 日的接驳列车只到断口边上，不能帮忙载人过去
  const shuttle = train && { gates: train.gates, crosses: train.gates.every((g) => gates.includes(g)) };
  // 折返站不在断口边上时，人还是要在断口前的最后一站等
  const dropOffs = gates.length ? c.turnbacks.map((g) => (gates.includes(g) ? g : lastBeforeGap(net, g, gates))) : [];

  const defaults: Settings = {
    buses: [{ count: c.knownBuses ?? 0, arrivesAt: 0 }],
    durationMin: story.durationMin,
    busCycleMin: c.busCycleMin,
    busSeats: assumptions.bus_single_seats.value,
    cityShare: assumptions.direction_share.value,
    trainCapacity: assumptions.train_capacity_range.value[0], // 车型不明，用最小的
    trainEveryMin: train?.everyMin ?? null,
  };

  const planWith = (s: Settings, durationMin: number, buses: BusBatch[], assign?: Assign): Plan =>
    makePlan(net, {
      legs: split.legs, closed, hourShare, startMin: story.startMin, durationMin, buses,
      train: shuttle?.crosses && s.trainEveryMin !== null ? { gates: shuttle.gates, everyMin: s.trainEveryMin, capacity: s.trainCapacity } : null,
      busSeats: s.busSeats, busCycleMin: s.busCycleMin, cityShare: s.cityShare,
      stepMin: assumptions.step_min.value, minBusPerStation: assumptions.min_bus_per_station.value, countWaiting: true, trainTakesWaiting: true,
      ...(assign && { assign }),
    });

  const arrivals = runTimes(story.startMin, headwayMin);
  const total = (list: readonly Pillar[], of: "people" | "byTrain") => list.reduce((n, p) => n + p[of], 0);
  const peak = (s: Settings): Peak => {
    const { trainEveryMin } = s;
    const departures = shuttle?.crosses && trainEveryMin !== null ? runTimes(story.startMin, () => trainEveryMin) : [];
    const pillars = pillarsOf(net, planWith(s, 60, []), dropOffs, arrivals, departures);
    return { pillars, demandShare: total(pillars.filter((p) => p.turnback), "people") / total(pillars, "people") };
  };

  const entries = new Map(gates.map((g) => [g, trips.reduce((n, t) => n + (t.from === g ? t.count : 0), 0)]));
  const same = new Map(gates.map((g) => [g, 1]));
  const dispatch = (s: Settings): Dispatch => {
    const run = (assign?: Assign) => planWith(s, s.durationMin, s.buses, assign);
    const rival = (name: string, p: Plan): Rival => ({
      name,
      most: Math.max(...p.steps.map((x) => [...x.backlog.values()].reduce((a, b) => a + b, 0))),
      atEnd: p.backlogAtEnd,
    });
    const plan = run();
    if (!gates.length) return { plan, rivals: [] };
    return {
      plan,
      rivals: [
        rival("Our method", plan),
        rival("By station entries", run((_, buses) => splitByWeight(entries, buses))),
        rival("Even split", run((_, buses) => splitByWeight(same, buses))),
      ],
    };
  };

  const missingLines = [...new Set([...net.stations.values()].map((s) => s.line))].filter(
    (line) => !trips.some((t) => net.platformsAt(t.from).some((p) => net.stations.get(p)!.line === line)),
  );
  // 没有资料的线上不画人，不然像是知道
  const known = (m: Map<string, number>) =>
    new Map([...m].filter(([way]) => !missingLines.includes(net.stations.get(way.split(">")[0]!)!.line)));
  const share = hourShare[Math.floor(story.startMin / 60)]!;
  const usualPeak = peak(defaults).pillars;
  const crossed = usualPeak.length ? total(usualPeak, "byTrain") / total(usualPeak, "people") : 0;
  const onlyRerouted = trips.map((t, i) => (split.kinds[i] === "reroute" ? t : { ...t, count: 0 }));
  return {
    id: c.id,
    key: c.key,
    story,
    chapters: chaptersOf(story.chapters, c.notices),
    notices: c.notices,
    sources: c.sources,
    closed,
    lines: c.lines,
    turnbacks: c.turnbacks,
    totals: split.totals,
    usual: c.usual ?? known(usualFlow(net, trips, share)),
    aboard: closed.size ? known(peopleOnTracks(net, trips, split, closed, share, crossed)) : new Map(),
    rerouted: closed.size ? known(peopleOnTracks(net, onlyRerouted, split, closed, share, 0)) : new Map(),
    headwayMin,
    shuttle,
    hourShare,
    entryShare: entryShare(trips, dropOffs, gates),
    mainStop: new Map(gates.map((g) => [g, mainStop(net, split.legs, g)])),
    knownBuses: c.knownBuses,
    busNote: c.busNote,
    defaults,
    limits: {
      busCycleMin: assumptions.bus_cycle_min.range,
      cityShare: assumptions.direction_share.range,
      trainCapacity: assumptions.train_capacity_range.value,
      busSeats: [assumptions.bus_single_seats.value, assumptions.bus_double_seats.value],
    },
    cycleNote: c.cycleNote,
    change: c.change,
    trusted: c.trusted,
    example: null,
    missingLines,
    peak,
    dispatch,
  };
}

/** 没有断线时，每段轨道上的人 */
function usualFlow(net: Network, trips: readonly Trip[], share: number): Map<string, number> {
  const open: Closure = new Set();
  const all: Split = { kinds: trips.map(() => "ok"), legs: [], totals: { ok: 0, reroute: 0, bridge: 0 } };
  return peopleOnTracks(net, trips, all, open, share, 1);
}

/** 真实的四场断线 */
export async function loadDay(base: BaseData, read: Read, id: IncidentId): Promise<Day> {
  const { net, incidents, assumptions } = base;
  const incident = incidents.find((i) => i.id === id);
  if (!incident) throw new Error(`找不到断线 ${id}`);
  const closed = incidentClosure(net, incident);
  const lines = [...new Set(incident.closed_edges.map(([a]) => net.stations.get(a)!.line))];
  const [trips, headwayMin] = await Promise.all([loadIncidentTrips(read, id), loadHeadway(read, lines[0]!)]);
  const split = splitTrips(net, trips, closed, assumptions.reroute_limit_min.value);
  const train = incident.shuttle_train;
  return makeDay(base, {
    id,
    key: id,
    story: STORIES[id],
    trips,
    split,
    closed,
    lines,
    turnbacks: Object.values(incident.turnback),
    notices: readNotices(net, lines[0]!, incident.timeline),
    sources: incident.sources,
    headwayMin,
    train: train && { gates: train.stations, everyMin: train.every_min },
    knownBuses: incident.buses.count,
    busNote: inEnglish(incident.buses.note),
    busCycleMin: assumedValues(assumptions, id).busCycleMin,
    cycleNote: inEnglish(assumptions.bus_cycle_min.by_incident[id].why),
    change: realChange(trips, split.kinds, lines),
    trusted: true,
  });
}

/** 自己点断：平常工作日的早上 8 点，任何一段，或公告写的一整段 */
export interface Sandbox {
  /** 还没点断时的画面 */
  whole: Day;
  cut: (section: Section) => Promise<Day>;
  /** 每条线的资料有什么问题；没问题就是空的 */
  warnings: ReadonlyMap<string, string[]>;
}

/** 自己点断时，接驳列车预设几分钟一班：跟 11 月 26 日一样 */
const SANDBOX_TRAIN_MIN = 12;

export async function loadSandbox(base: BaseData, read: Read, lineNames: ReadonlyMap<string, string>): Promise<Sandbox> {
  const { net, hourShare, assumptions } = base;
  const trips = await loadTypicalTrips(read);
  const usual = usualFlow(net, trips, hourShare[Math.floor(PICKING.startMin / 60)]!);
  const warnings = new Map([...qualityOf(net, trips)].map(([line, q]) => [line, warningsFor(lineNames.get(line) ?? line, q)]));
  const common = {
    id: "X" as const,
    trips,
    usual,
    notices: [],
    sources: [],
    knownBuses: null,
    busNote: "",
    // 没查过车程的断线都用同一个假设
    busCycleMin: assumptions.bus_cycle_min.by_incident.A.value,
    cycleNote: "Drive time not checked here, pure assumption",
    change: null,
    trusted: true,
  };
  const whole = makeDay(base, {
    ...common,
    key: "X",
    story: PICKING,
    split: { kinds: trips.map(() => "ok"), legs: [], totals: { ok: 0, reroute: 0, bridge: 0 } },
    closed: new Set(),
    lines: [],
    turnbacks: [],
    headwayMin: () => 60,
    train: null,
  });

  const cut = async (section: Section): Promise<Day> => {
    const pair = [section[0]!, section.at(-1)!] as const;
    const line = net.stations.get(pair[0])!.line;
    const headwayMin = await loadHeadway(read, line);
    const closed = net.close(tracksOf(section));
    const split = splitTrips(net, trips, closed, assumptions.reroute_limit_min.value);
    const ends = pair.map((p) => net.gateOf(p)) as [string, string];
    const day = makeDay(base, {
      ...common, split, closed, headwayMin,
      key: `X ${pair.join("-")}`,
      story: storyForCut(net, pair, split.totals, warnings.get(line)!),
      lines: [line],
      turnbacks: ends,
      trusted: warnings.get(line)!.length === 0,
      train: { gates: section.map((p) => net.gateOf(p)), everyMin: SANDBOX_TRAIN_MIN },
    });
    // 没有人知道手上有几辆，所以用算出来的最少需要做示范，画面会写明是示范
    const example = day.dispatch(day.defaults).plan.busesNeeded.min;
    return { ...day, example, defaults: { ...day.defaults, buses: [{ count: example, arrivesAt: 0 }] } };
  };
  // 点选时没有时间轴，光点一直走
  const chapters: Chapter[] = [{ kind: "usual", title: PICKING.usual.title, start: 0, end: 3600 }];
  return { whole: { ...whole, chapters }, cut, warnings };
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
function lastBeforeGap(net: Network, from: string, gates: readonly string[]): string {
  const tree = net.tree(from);
  return gates.reduce((a, b) => (net.path(tree, b).minutes < net.path(tree, a).minutes ? b : a));
}

function mainStop(net: Network, legs: readonly { from: string; to: string; count: number }[], gate: string) {
  const linesAt = (g: string) => net.platformsAt(g).map((p) => net.stations.get(p)!.line);
  const reachable = legs
    .filter((l) => l.from === gate)
    .sort((a, b) => b.count - a.count)
    .map(({ to }) => ({ to, line: linesAt(gate).find((l) => linesAt(to).includes(l)) }));
  const best = reachable.find((r) => r.line);
  if (!best?.line) throw new Error(`${nameOf(net, gate)} 没有同线的站可以去`);
  return { line: best.line, to: best.to };
}
