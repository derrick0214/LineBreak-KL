/** One disruption, real or your own: the network is worked out once, and changing an assumption only redoes the dispatch. */
import { type BaseData, loadHeadway, loadIncidentTrips, loadTypicalTrips, type IncidentTrip, type Read } from "../data/load";
import { type Assign, splitByWeight } from "../engine/dispatch";
import { type Closure, type Kind, type Network, type Split, splitTrips, type Trip } from "../engine/network";
import { type BusBatch, makePlan, type Plan } from "../engine/plan";
import { assumedValues, incidentClosure, type IncidentId } from "../engine/scenarios";
import { entryShare, nameOf, peopleOnTracks, type Pillar, pillarsOf, runTimes } from "./moment";
import { type Notice, readNotices } from "./notices";
import { qualityOf, warningsFor } from "./quality";
import { PICKING, type Section, storyForCut, tracksOf } from "./sandbox";
import { STORIES, type Story } from "./stories";
import { type Chapter, chaptersOf } from "./timeline";

/** docs/FINDINGS.md section 2, 26 November. Only people who entered and left on the Kelana Jaya line. */
export const REAL_TRIPS = { usual: 41_700, actual: 33_091 };

/** What the controller can change on the panel */
export interface Settings {
  /** The first batch is on hand now, the others arrive later */
  buses: BusBatch[];
  durationMin: number;
  busCycleMin: number;
  busSeats: number;
  cityShare: number;
  trainCapacity: number;
  /** Minutes between shuttle trains. null = no shuttle train */
  trainEveryMin: number | null;
}

export interface Peak {
  pillars: Pillar[];
  /** Share of the shuttle demand at the turn-back stations */
  demandShare: number;
}

export interface Rival {
  name: string;
  /** The most people waiting at any one time */
  most: number;
  /** People still waiting when time is up */
  atEnd: number;
  /** Minutes from the start until nobody waits at the slowest station */
  slowest: number;
}

export interface Dispatch {
  plan: Plan;
  /** The first one is our method. Empty if nobody needs a shuttle. */
  rivals: Rival[];
}

type Limit = readonly [min: number, max: number];

/** X = your own cut */
export type DayId = IncidentId | "X";

export interface Day {
  id: DayId;
  /** Different for every disruption and every segment, used to remember changed numbers */
  key: string;
  story: Story;
  chapters: Chapter[];
  notices: Notice[];
  sources: readonly string[];
  closed: Closure;
  /** The lines the break runs through, the main one first */
  lines: string[];
  /** Where trains turn back, according to the data */
  turnbacks: string[];
  /** The three kinds of trips, people per day */
  totals: Record<Kind, number>;
  /** People on trains at this moment on an ordinary day */
  usual: Map<string, number>;
  /** People on trains after the cut. Uses the original assumptions and is not redone when the panel changes. */
  aboard: Map<string, number>;
  /** Of those, the people taking another line */
  rerouted: Map<string, number>;
  /** Usual minutes between trains, minute counted from midnight. The real service that day is unknown. */
  headwayMin: (minute: number) => number;
  /** Before anything is cut: minutes between trains on every line at that time of day */
  service?: ReadonlyMap<string, number>;
  /** Where the shuttle train runs. crosses = whether it goes across the break. */
  shuttle: { gates: string[]; crosses: boolean } | null;
  hourShare: readonly number[];
  /** Share of entries at the affected stations that are at the turn-back stations */
  entryShare: number;
  /** Which station inside the break each station's buses drive to, on the same line */
  mainStop: Map<string, { line: string; to: string }>;
  /** Number of buses in the notices. null = not found */
  knownBuses: number | null;
  busNote: string;
  defaults: Settings;
  limits: { busCycleMin: Limit; cityShare: Limit; trainCapacity: Limit; busSeats: Limit };
  /** What the bus round trip is based on */
  cycleNote: string;
  /** How far the real gate counts were above or below usual that day, affected lines only. Your own cuts have no real figures. */
  change: Record<Kind, number> | null;
  /** Lines with no data at all */
  missingLines: string[];
  /** Whether the data for the cut line is complete. If not, never say "enough" */
  trusted: boolean;
  /** For your own cut, an example number of buses to start from. null for real disruptions */
  example: number | null;
  peak: (s: Settings) => Peak;
  dispatch: (s: Settings) => Dispatch;
  /** The same with more buses from the start */
  withMore: (s: Settings, extra: number) => Omit<Rival, "name">;
}

/** What makeDay needs. Anything not listed here is worked out from these. */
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
  /** People usually on trains, if already worked out */
  usual?: Map<string, number>;
}

function makeDay({ net, hourShare, assumptions }: BaseData, c: Case): Day {
  const { story, split, closed, trips, train, headwayMin } = c;
  const gates = [...new Set(split.legs.map((l) => l.from))].sort();
  // On 28 May the shuttle train only reached the edge of the break, so it could not carry people across
  const shuttle = train && { gates: train.gates, crosses: train.gates.every((g) => gates.includes(g)) };
  // If trains turn back before the edge of the break, people still wait at the last station before it
  const dropOffs = gates.length ? c.turnbacks.map((g) => (gates.includes(g) ? g : lastBeforeGap(net, g, gates))) : [];

  const defaults: Settings = {
    buses: [{ count: c.knownBuses ?? 0, arrivesAt: 0 }],
    durationMin: story.durationMin,
    busCycleMin: c.busCycleMin,
    busSeats: assumptions.bus_single_seats.value,
    cityShare: assumptions.direction_share.value,
    trainCapacity: assumptions.train_capacity_range.value[0], // Train type unknown, so use the smallest
    trainEveryMin: train?.everyMin ?? null,
  };

  const planWith = (s: Settings, durationMin: number, buses: BusBatch[], assign?: Assign): Plan =>
    makePlan(net, {
      legs: split.legs, closed, hourShare, startMin: story.startMin, durationMin, buses,
      train: shuttle?.crosses && s.trainEveryMin !== null ? { gates: shuttle.gates, everyMin: s.trainEveryMin, capacity: s.trainCapacity } : null,
      busSeats: s.busSeats, busCycleMin: s.busCycleMin, cityShare: s.cityShare,
      stepMin: assumptions.step_min.value, minBusPerStation: assumptions.min_bus_per_station.value, countWaiting: true, trainTakesWaiting: true, shareWait: true,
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
  const left = (p: Plan) => ({ most: Math.max(0, ...p.steps.map((x) => [...x.backlog.values()].reduce((a, b) => a + b, 0))), atEnd: p.backlogAtEnd, slowest: p.slowestStation });
  const withMore = (s: Settings, extra: number) => {
    const [first, ...later] = s.buses;
    return left(planWith(s, s.durationMin, [{ ...first!, count: first!.count + extra }, ...later]));
  };
  const dispatch = (s: Settings): Dispatch => {
    const run = (assign?: Assign) => planWith(s, s.durationMin, s.buses, assign);
    const rival = (name: string, p: Plan): Rival => ({ name, ...left(p) });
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
  // Do not draw people on lines without data, or it would look as if we knew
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
    withMore,
  };
}

/** People on each track when nothing is cut */
function usualFlow(net: Network, trips: readonly Trip[], share: number): Map<string, number> {
  const open: Closure = new Set();
  const all: Split = { kinds: trips.map(() => "ok"), legs: [], totals: { ok: 0, reroute: 0, bridge: 0 } };
  return peopleOnTracks(net, trips, all, open, share, 1);
}

/** The four real disruptions */
export async function loadDay(base: BaseData, read: Read, id: IncidentId): Promise<Day> {
  const { net, incidents, assumptions } = base;
  const incident = incidents.find((i) => i.id === id);
  if (!incident) throw new Error(`Disruption not found: ${id}`);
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
    busNote: incident.buses.note,
    busCycleMin: assumedValues(assumptions, id).busCycleMin,
    cycleNote: assumptions.bus_cycle_min.by_incident[id].why,
    change: realChange(trips, split.kinds, lines),
    trusted: true,
  });
}

/** Your own cut: 8 am on an ordinary weekday, any segment, or a whole section named in a notice */
export interface Sandbox {
  /** The view before anything is cut */
  whole: Day;
  cut: (section: Section) => Promise<Day>;
  /** What is wrong with each line's data. Empty if nothing */
  warnings: ReadonlyMap<string, string[]>;
}

/** Default minutes between shuttle trains for your own cut, same as 26 November */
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
    // Disruptions whose drive time was not checked share one assumption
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
    // Nobody knows how many buses are on hand, so start from the calculated minimum as an example. The page says it is an example
    const example = day.dispatch(day.defaults).plan.busesNeeded.min;
    return { ...day, example, defaults: { ...day.defaults, buses: [{ count: example, arrivesAt: 0 }] } };
  };
  // No timeline while choosing, the dots just keep moving
  const chapters: Chapter[] = [{ kind: "usual", title: PICKING.usual.title, start: 0, end: 3600 }];
  const lines = [...new Set([...net.stations.values()].map((s) => s.line))];
  const service = new Map(await Promise.all(lines.map(async (line) => [line, (await loadHeadway(read, line))(PICKING.startMin)] as const)));
  return { whole: { ...whole, chapters, service }, cut, warnings };
}

/** Same as reference/fair_check.py: affected lines only, leaving out usual numbers that were filled in */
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

/** Going from the turn-back station towards the break, the first station where people need a shuttle */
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
  if (!best?.line) throw new Error(`${nameOf(net, gate)} has no station on the same line to go to`);
  return { line: best.line, to: best.to };
}
