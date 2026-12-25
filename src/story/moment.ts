/**
 * 放人那一小时的数字：每个站有多少人被放下来，路网上有多少人在车上。
 * 全部是模拟：平常人数 × 那个小时的比例，再走一遍 src/engine 的计算。
 */
import { type Closure, type Network, type Split, trackKey, type Trip } from "../engine/network";
import type { Plan } from "../engine/plan";

/** 第几分钟，几个人 */
export interface Wave {
  minute: number;
  people: number;
}

/** 一个站这一小时要接驳的人 */
export interface Pillar {
  gate: string;
  name: string;
  /** 折返站 = 列车在这里掉头，把整车人放下来 */
  turnback: boolean;
  people: number;
  /** 接驳列车载走的 */
  byTrain: number;
  /** 载不走，要等巴士的 */
  waiting: number;
  /** 每班掉头列车放下几人 */
  landings: Wave[];
  /** 每班接驳列车载走几人 */
  departures: Wave[];
}

/**
 * plan：没有巴士的一小时。arrivals：掉头列车几分钟到，最后一班要在第 60 分钟。
 * departures：接驳列车几分钟开，也是最后一班在第 60 分钟；没有接驳列车就是空的。
 */
export function pillarsOf(
  net: Network,
  plan: Plan,
  turnbacks: readonly string[],
  arrivals: readonly number[],
  departures: readonly number[],
): Pillar[] {
  const step = 60 / plan.steps.length;
  /** 从头到第几分钟，一共几人 */
  const upTo = (minute: number, perHour: (s: Plan["steps"][number]) => number) =>
    plan.steps.reduce((n, s) => n + (perHour(s) * Math.min(step, Math.max(0, minute - s.at))) / 60, 0);
  const waves = (times: readonly number[], perHour: (s: Plan["steps"][number]) => number): Wave[] =>
    times.map((minute, i) => ({ minute, people: upTo(minute, perHour) - upTo(times[i - 1] ?? 0, perHour) }));
  return [...plan.steps[0]!.demand.keys()].map((gate) => {
    const all = (s: Plan["steps"][number]) => s.demand.get(gate)!;
    // 列车有空位时会补载在等的人，所以可能是负数
    const left = (s: Plan["steps"][number]) => s.need.get(gate)! - (s.caughtUp.get(gate)! * 60) / step;
    const people = upTo(60, all);
    const waiting = upTo(60, left);
    return {
      gate,
      name: nameOf(net, gate),
      turnback: turnbacks.includes(gate),
      people,
      byTrain: people - waiting,
      waiting,
      landings: waves(arrivals, all),
      departures: waves(departures, (s) => all(s) - left(s)),
    };
  });
}

/** 资料里 CGC 的大小写不对 */
export const nameOf = (net: Network, gate: string): string =>
  net.stations.get(net.platformsAt(gate)[0]!)!.name.replace("Cgc", "CGC");

/** 一小时里几分钟有一班车。班次照当时的间隔，最后一班算在第 60 分钟，人数才加得齐。 */
export function runTimes(startMin: number, everyMin: (minute: number) => number): number[] {
  const out: number[] = [];
  for (let m = everyMin(startMin); m < 60 - 1e-6; m += everyMin(startMin + m)) out.push(m);
  // 最后一班太靠近第 60 分钟就合成一班
  if (out.length > 1 && 60 - out.at(-1)! < everyMin(startMin + 59) / 2) out.pop();
  return [...out, 60];
}

/** 这些站占受影响各站进站人数的几成 */
export function entryShare(trips: readonly Trip[], some: readonly string[], all: readonly string[]): number {
  let part = 0;
  let total = 0;
  for (const t of trips) {
    if (all.includes(t.from)) total += t.count;
    if (some.includes(t.from)) part += t.count;
  }
  return part / total;
}

/**
 * 某一刻，每段轨道、每个方向有多少人坐在车里。key 是「月台>月台」。
 *
 * 人数 = 每小时经过的人 × 那段车程。断口上不画人。
 * 需要接驳的人，过了断口之后只算接驳列车载得走的部分（crossed，0 至 1）。
 */
export function peopleOnTracks(
  net: Network,
  trips: readonly Trip[],
  split: Split,
  closed: Closure,
  hourShare: number,
  crossed: number,
): Map<string, number> {
  const out = new Map<string, number>();
  const cutTrees = new Map<string, ReturnType<Network["tree"]>>();
  trips.forEach((trip, i) => {
    if (trip.count === 0) return;
    let tree = net.tree(trip.from);
    if (split.kinds[i] === "reroute") {
      tree = cutTrees.get(trip.from) ?? net.tree(trip.from, closed);
      cutTrees.set(trip.from, tree);
    }
    const p = net.path(tree, trip.to).platforms;
    let perHour = trip.count * hourShare;
    let passed = false;
    for (let j = 0; j + 1 < p.length; j++) {
      const key = trackKey(p[j]!, p[j + 1]!);
      if (!net.tracks.has(key)) continue;
      if (closed.has(key)) {
        if (!passed) perHour *= crossed;
        passed = true;
        continue;
      }
      const minutes = tree.minutes.get(p[j + 1]!)! - tree.minutes.get(p[j]!)!;
      const way = `${p[j]}>${p[j + 1]}`;
      out.set(way, (out.get(way) ?? 0) + (perHour * minutes) / 60);
    }
  });
  return out;
}
