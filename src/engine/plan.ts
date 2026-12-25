/**
 * 派车方案（F3、F4、F5、F12）：接驳列车先载，剩下的给巴士，每 10 分钟滚动一次。
 *
 * 全部是模拟。算法跟 reference/plan.py 一样，两个开关开着和关掉都一样。
 * 假设值都由外面传进来，这里不藏预设值。
 */
import { type Assign, assignBuses, stillWaiting } from "./dispatch";
import { type Closure, type Leg, type Network, boardings } from "./network";

/** Masjid Jamek。离它越来越近 = 往市中心 */
const CITY_HUB = "KJ13";

export interface BusBatch {
  count: number;
  /** 断线开始后几分钟才到 */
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
  /** 从午夜算起几分钟 */
  startMin: number;
  durationMin: number;
  buses: readonly BusBatch[];
  train: ShuttleTrain | null;
  /** 每小时占全天的比例，24 个数，加起来约 1 */
  hourShare: readonly number[];
  busSeats: number;
  busCycleMin: number;
  /** 往市中心的人占几成，0 至 1 */
  cityShare: number;
  stepMin: number;
  minBusPerStation: number;
  /**
   * 派车时，已经在等的人算不算进去。画面一律用 true。
   * false 是旧算法，会让巴士闲着、人还在等，只留给测试对照。
   */
  countWaiting: boolean;
  /**
   * 列车载完新到的人还有空位，载不载已经在等的人。画面一律用 true。
   * false 是旧算法，会让列车空着开走、人还在等，只留给测试对照。
   */
  trainTakesWaiting: boolean;
  /** 换一种派法来比较；不填就是我们的方法 */
  assign?: Assign;
}

export interface PlanStep {
  /** 断线开始后几分钟 */
  at: number;
  /** 每小时要接驳几人，还没扣掉列车 */
  demand: Map<string, number>;
  /** 列车载走之后，每小时还剩几人要靠巴士 */
  need: Map<string, number>;
  /** 这一步里，列车用空位载走几个已经在等的人（不是每小时） */
  caughtUp: Map<string, number>;
  buses: Map<string, number>;
  /** 这一步结束时还有几人在等 */
  backlog: Map<string, number>;
}

/** 最少 = 来回都载满；最多 = 只有一边载满 */
export interface Range {
  min: number;
  max: number;
}

export interface Plan {
  steps: PlanStep[];
  /** 整段时间要靠巴士的总人数 */
  needTotal: number;
  backlogAtEnd: number;
  busesNeeded: Range;
  busesShort: Range;
}

export function makePlan(net: Network, input: PlanInput): Plan {
  check(input);
  const { legs, train, stepMin, startMin } = input;
  const route = shuttleRoutes(net, input.closed);
  const towardCity = cityBound(net, legs);
  const gates = [...boardings(legs).keys()].sort();
  const perBus = (input.busSeats * 60) / input.busCycleMin;
  const perStep = stepMin / 60;

  const assign = input.assign ?? ((need, buses, capacity) => assignBuses(need, buses, capacity, input.minBusPerStation));
  /** 每条需求还有几人在等。要知道去哪里，才知道能不能搭列车。 */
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
    // 在等的人要在这一步内载走，所以换算成每小时
    const want = input.countWaiting ? new Map(gates.map((g) => [g, need.get(g)! + left.get(g)! / perStep])) : need;
    const buses = assign(want, here, perBus);
    // 巴士不挑人：同一个站的人，按比例上车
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
  };
}

function check(i: PlanInput): void {
  const positive = { durationMin: i.durationMin, busSeats: i.busSeats, busCycleMin: i.busCycleMin, stepMin: i.stepMin };
  for (const [k, v] of Object.entries(positive)) if (!(v > 0 && v < Infinity)) throw new Error(`${k} 要大过 0`);
  if (!(i.startMin >= 0 && i.startMin < Infinity)) throw new Error("startMin 不能是负数");
  if (!(i.cityShare >= 0 && i.cityShare <= 1)) throw new Error("cityShare 要在 0 到 1 之间");
  if (i.hourShare.length !== 24) throw new Error("hourShare 要有 24 个小时");
  for (const b of i.buses) {
    if (!Number.isInteger(b.count) || b.count < 0) throw new Error(`巴士数量不对：${b.count}`);
    if (Number.isNaN(b.arrivesAt)) throw new Error("不知道巴士几时到，要先问清楚");
  }
  if (i.train && !(i.train.everyMin > 0 && i.train.capacity >= 0)) throw new Error("接驳列车的班次或载客量不对");
}

/** 哪些需求是往市中心的 */
function cityBound(net: Network, legs: readonly Leg[]): boolean[] {
  const { minutes } = net.tree(CITY_HUB);
  const far = (gate: string) => Math.min(...net.platformsAt(gate).map((p) => minutes.get(p) ?? Infinity));
  return legs.map((l) => far(l.to) < far(l.from));
}

/** 某一小时的需求。先按方向分，再按每条需求的大小分。 */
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

/** 扣掉接驳列车载走的人。上车站和下车站都有列车停才算。每个方向的运力看最挤的一段。 */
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
 * 列车载完新到的人，剩下的空位载多少在等的人（每条需求几人）。
 * 每一段都不能超载，在等的人按比例上车。all、rest 是每小时的新需求和列车载不走的。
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

/** 断口路段里，从一个闸口到另一个闸口，依次经过哪些闸口 */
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
  throw new Error(`${from} 至 ${to} 不在断口路段里`);
}

/** 每一段、每个方向，有多少人 */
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

/** 最挤的一段、一个方向，有多少人 */
const peakLoad = (legs: readonly Leg[], route: Route): number => Math.max(0, ...loads(legs, route).values());

function perGate(legs: readonly Leg[], gates: readonly string[]): Map<string, number> {
  const sum = boardings(legs);
  return new Map(gates.map((g) => [g, sum.get(g) ?? 0]));
}

const wholeBuses = (people: number, perBus: number): number => Math.max(0, Math.ceil(people / perBus - 1e-9));
