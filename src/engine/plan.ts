/**
 * The dispatch plan (F3, F4, F5, F12): shuttle trains load first, buses take the rest, rolled forward every 10 minutes.
 *
 * All of it is simulated. Same method as reference/plan.py, with every switch on or off.
 * Every assumption is passed in. No hidden defaults here.
 */
import { type Assign, assignBuses, assignFairly, stillWaiting } from "./dispatch";
import { type Closure, type Leg, type Network, boardings } from "./network";

/** Masjid Jamek. Getting closer to it = heading downtown */
const CITY_HUB = "KJ13";

export interface BusBatch {
  count: number;
  /** Minutes after the disruption starts */
  arrivesAt: number;
}

export interface ShuttleTrain {
  gates: readonly string[];
  everyMin: number;
  capacity: number;
}

export interface PlanInput {
  legs: readonly Leg[];
  closed: Closure;
  /** Minutes from midnight */
  startMin: number;
  durationMin: number;
  buses: readonly BusBatch[];
  train: ShuttleTrain | null;
  /** Each hour's share of the day: 24 numbers adding up to about 1 */
  hourShare: readonly number[];
  busSeats: number;
  busCycleMin: number;
  /** Share of people heading downtown, 0 to 1 */
  cityShare: number;
  stepMin: number;
  minBusPerStation: number;
  /**
   * Whether people already waiting count when dispatching. The page always uses true.
   * false is an old method that leaves buses idle while people wait. Kept only so tests can compare.
   */
  countWaiting: boolean;
  /**
   * Whether a shuttle train with room left also takes people already waiting. The page always uses true.
   * false is an old method that sends trains off with empty seats while people wait. Kept only so tests can compare.
   */
  trainTakesWaiting: boolean;
  /**
   * Whether the wait is shared between stations. The page always uses true.
   * false is an old method that always serves the longest queue first. Kept only so tests can compare.
   */
  shareWait: boolean;
  /** Another way to dispatch, for comparison. Ours if left out */
  assign?: Assign;
}

export interface PlanStep {
  /** Minutes after the start of the disruption */
  at: number;
  /** People per hour who need a shuttle, before taking off the trains */
  demand: Map<string, number>;
  /** People per hour left for the buses after the trains */
  need: Map<string, number>;
  /** People already waiting that the trains take with their spare room in this step (not per hour) */
  caughtUp: Map<string, number>;
  buses: Map<string, number>;
  /** People still waiting at the end of this step */
  backlog: Map<string, number>;
}

/** min = full both ways, max = full one way only */
export interface Range {
  min: number;
  max: number;
}

export interface Plan {
  steps: PlanStep[];
  /** Everyone who needs a bus over the whole time */
  needTotal: number;
  backlogAtEnd: number;
  busesNeeded: Range;
  busesShort: Range;
  /**
   * Minutes from the start until nobody waits at the slowest station. If people are left at the end,
   * it counts on at the pace of the last step with nobody new arriving. Infinity = never at that pace.
   */
  slowestStation: number;
}

/**
 * Sharing the wait must never cost more people waiting. In few cases it would, because who is left behind changes
 * how many the shuttle train can pick up. If that happens in any step, the whole plan uses the old method.
 */
export function makePlan(net: Network, input: PlanInput): Plan {
  check(input);
  if (input.assign) return planWith(net, input, input.assign);
  const old = planWith(net, input, (need, buses, capacity) => assignBuses(need, buses, capacity, input.minBusPerStation));
  if (!input.shareWait) return old;
  const fair = planWith(net, input, (need, buses, capacity) => assignFairly(need, buses, capacity, input.minBusPerStation));
  const waiting = (p: Plan, i: number) => [...p.steps[i]!.backlog.values()].reduce((a, b) => a + b, 0);
  return fair.steps.every((_, i) => waiting(fair, i) <= waiting(old, i) + 1) ? fair : old;
}

function planWith(net: Network, input: PlanInput, assign: Assign): Plan {
  const { legs, train, stepMin, startMin } = input;
  const route = shuttleRoutes(net, input.closed);
  const towardCity = cityBound(net, legs);
  const gates = [...boardings(legs).keys()].sort();
  const perBus = (input.busSeats * 60) / input.busCycleMin;
  const perStep = stepMin / 60;

  /** People still waiting, per demand. The destination matters, because it decides whether the train is any use to them. */
  let waiting = legs.map(() => 0);
  let atGate = perGate([], gates);

  const steps: PlanStep[] = [];
  const busesNeeded: Range = { min: 0, max: 0 };
  for (let at = 0; at < input.durationMin; at += stepMin) {
    const hour = Math.floor((startMin + at) / 60) % 24;
    const all = hourlyLegs(legs, towardCity, input.hourShare[hour]!, input.cityShare);
    const rest = train ? afterTrain(all, towardCity, route, train) : all;
    const need = perGate(rest, gates);
    const caught =
      train && input.trainTakesWaiting
        ? spareSeats(legs, waiting, all, rest, towardCity, route, train, perStep)
        : legs.map(() => 0);
    waiting = waiting.map((n, i) => n - caught[i]!);
    const left = perGate(legs.map((l, i) => ({ ...l, count: waiting[i]! })), gates);
    const here = input.buses.reduce((n, b) => n + (b.arrivesAt <= at ? b.count : 0), 0);
    // People waiting should be gone within this step, so turn them into a rate per hour
    const want = input.countWaiting ? new Map(gates.map((g) => [g, need.get(g)! + left.get(g)! / perStep])) : need;
    const buses = assign(want, here, perBus);
    // Buses do not choose: people at a station board in proportion
    const stay = new Map(
      gates.map((g) => {
        const here = need.get(g)! * perStep + left.get(g)!;
        return [g, here > 0 ? stillWaiting(here, buses.get(g)! * perBus * perStep) / here : 0] as const;
      }),
    );
    waiting = waiting.map((n, i) => (rest[i]!.count * perStep + n) * stay.get(legs[i]!.from)!);
    const backlog = perGate(legs.map((l, i) => ({ ...l, count: waiting[i]! })), gates);
    const caughtUp = perGate(legs.map((l, i) => ({ ...l, count: caught[i]! })), gates);
    steps.push({ at, demand: perGate(all, gates), need, caughtUp, buses, backlog });
    atGate = backlog;
    busesNeeded.min = Math.max(busesNeeded.min, wholeBuses(peakLoad(rest, route), perBus));
    busesNeeded.max = Math.max(
      busesNeeded.max,
      [...need.values()].reduce((sum, n) => sum + wholeBuses(n, perBus), 0),
    );
  }

  const total = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);
  const needTotal = total(steps.map((s) => total(s.need.values()) * perStep));
  const backlogAtEnd = total(atGate.values());
  const owned = input.buses.reduce((n, b) => n + b.count, 0);
  return {
    steps,
    needTotal,
    backlogAtEnd,
    busesNeeded,
    busesShort: { min: Math.max(0, busesNeeded.min - owned), max: Math.max(0, busesNeeded.max - owned) },
    slowestStation: Math.max(0, ...gates.map((g) => clearAfter(g, steps, perBus, stepMin))),
  };
}

/** Minutes from the start until nobody waits at a station */
function clearAfter(gate: string, steps: readonly PlanStep[], perBus: number, stepMin: number): number {
  const busy = steps.findLastIndex((s) => s.backlog.get(gate)! > 0.5);
  if (busy < 0) return 0;
  if (busy < steps.length - 1) return (busy + 2) * stepMin;
  const last = steps[busy]!;
  const byTrain = ((last.demand.get(gate)! - last.need.get(gate)!) * stepMin) / 60 + last.caughtUp.get(gate)!;
  const perMinute = (last.buses.get(gate)! * perBus) / 60 + byTrain / stepMin;
  return steps.length * stepMin + (perMinute > 0 ? last.backlog.get(gate)! / perMinute : Infinity);
}

function check(i: PlanInput): void {
  const positive = { durationMin: i.durationMin, busSeats: i.busSeats, busCycleMin: i.busCycleMin, stepMin: i.stepMin };
  for (const [k, v] of Object.entries(positive)) if (!(v > 0 && v < Infinity)) throw new Error(`${k} must be above 0`);
  if (!(i.startMin >= 0 && i.startMin < Infinity)) throw new Error("startMin cannot be negative");
  if (!(i.cityShare >= 0 && i.cityShare <= 1)) throw new Error("cityShare must be between 0 and 1");
  if (i.hourShare.length !== 24) throw new Error("hourShare must have 24 hours");
  for (const b of i.buses) {
    if (!Number.isInteger(b.count) || b.count < 0) throw new Error(`Bad number of buses: ${b.count}`);
    if (Number.isNaN(b.arrivesAt)) throw new Error("No arrival time for these buses. Ask first");
  }
  if (i.train && !(i.train.everyMin > 0 && i.train.capacity >= 0)) throw new Error("Bad shuttle train interval or capacity");
}

/** Which demands head downtown */
function cityBound(net: Network, legs: readonly Leg[]): boolean[] {
  const { minutes } = net.tree(CITY_HUB);
  const far = (gate: string) => Math.min(...net.platformsAt(gate).map((p) => minutes.get(p) ?? Infinity));
  return legs.map((l) => far(l.to) < far(l.from));
}

/** Demand in a given hour. Split by direction first, then by the size of each demand. */
function hourlyLegs(legs: readonly Leg[], towardCity: readonly boolean[], share: number, cityShare: number): Leg[] {
  let city = 0;
  let away = 0;
  legs.forEach((l, i) => (towardCity[i] ? (city += l.count) : (away += l.count)));
  const total = (city + away) * share;
  return legs.map((l, i) => {
    const [side, w] = towardCity[i] ? [city, cityShare] : [away, 1 - cityShare];
    return { ...l, count: side > 0 ? (total * w * l.count) / side : 0 };
  });
}

/** Takes off the people carried by shuttle trains. Both stations must be served. Capacity each way is set by the most crowded track. */
function afterTrain(legs: readonly Leg[], towardCity: readonly boolean[], route: Route, train: ShuttleTrain): Leg[] {
  const stops = new Set(train.gates);
  const perHour = (train.capacity * 60) / train.everyMin;
  const rides = (l: Leg) => stops.has(l.from) && stops.has(l.to);
  const out = [...legs];
  for (const side of [true, false]) {
    const peak = peakLoad(legs.filter((l, i) => towardCity[i] === side && rides(l)), route);
    if (peak <= 0) continue;
    const carried = Math.min(1, perHour / peak);
    legs.forEach((l, i) => {
      if (towardCity[i] === side && rides(l)) out[i] = { ...l, count: l.count * (1 - carried) };
    });
  }
  return out;
}

/**
 * After the new arrivals, how many waiting people fit into the trains' spare room (per demand).
 * No track may be overloaded, and waiting people board in proportion. all and rest are the new demand per hour and what the trains could not take.
 */
function spareSeats(
  legs: readonly Leg[],
  waiting: readonly number[],
  all: readonly Leg[],
  rest: readonly Leg[],
  towardCity: readonly boolean[],
  route: Route,
  train: ShuttleTrain,
  perStep: number,
): number[] {
  const stops = new Set(train.gates);
  const seats = ((train.capacity * 60) / train.everyMin) * perStep;
  const out = legs.map(() => 0);
  for (const side of [true, false]) {
    const rides = legs.map((l, i) => towardCity[i] === side && stops.has(l.from) && stops.has(l.to));
    const load = (count: (i: number) => number) => loads(legs.map((l, i) => ({ ...l, count: rides[i] ? count(i) : 0 })), route);
    const used = load((i) => (all[i]!.count - rest[i]!.count) * perStep);
    let part = 1;
    for (const [track, n] of load((i) => waiting[i]!)) {
      if (n > 0) part = Math.min(part, Math.max(0, seats - (used.get(track) ?? 0)) / n);
    }
    legs.forEach((_, i) => {
      if (rides[i]) out[i] = waiting[i]! * part;
    });
  }
  return out;
}

/** Inside the break, the gates passed on the way from one gate to another */
type Route = (from: string, to: string) => readonly string[];

function shuttleRoutes(net: Network, closed: Closure): Route {
  const next = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    const s = next.get(a);
    if (s) s.add(b);
    else next.set(a, new Set([b]));
  };
  for (const key of closed) {
    const [a, b] = net.tracks.get(key)!;
    add(net.gateOf(a), net.gateOf(b));
    add(net.gateOf(b), net.gateOf(a));
  }
  const known = new Map<string, readonly string[]>();
  return (from, to) => {
    const key = `${from}>${to}`;
    let path = known.get(key);
    if (!path) known.set(key, (path = walk(next, from, to)));
    return path;
  };
}

function walk(next: ReadonlyMap<string, ReadonlySet<string>>, from: string, to: string): string[] {
  const queue = [[from]];
  const seen = new Set([from]);
  for (const path of queue) {
    const here = path.at(-1)!;
    if (here === to) return path;
    for (const g of [...(next.get(here) ?? [])].sort()) {
      if (seen.has(g)) continue;
      seen.add(g);
      queue.push([...path, g]);
    }
  }
  throw new Error(`${from} to ${to} is not inside the break`);
}

/** People on each track in each direction */
function loads(legs: readonly Leg[], route: Route): Map<string, number> {
  const load = new Map<string, number>();
  for (const l of legs) {
    const p = route(l.from, l.to);
    for (let i = 0; i + 1 < p.length; i++) {
      const key = `${p[i]}>${p[i + 1]}`;
      load.set(key, (load.get(key) ?? 0) + l.count);
    }
  }
  return load;
}

/** People on the most crowded track in one direction */
const peakLoad = (legs: readonly Leg[], route: Route): number => Math.max(0, ...loads(legs, route).values());

function perGate(legs: readonly Leg[], gates: readonly string[]): Map<string, number> {
  const sum = boardings(legs);
  return new Map(gates.map((g) => [g, sum.get(g) ?? 0]));
}

const wholeBuses = (people: number, perBus: number): number => Math.max(0, Math.ceil(people / perBus - 1e-9));
