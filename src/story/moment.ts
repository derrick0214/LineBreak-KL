/**
 * 画面某一刻的数字：每个站有多少人被放下来，路网上有多少人在车上。
 * 全部是模拟：平常人数 × 那个小时的比例，再走一遍 src/engine 的计算。
 */
import { type Closure, type Network, type Split, trackKey, type Trip } from "../engine/network";
import type { Plan } from "../engine/plan";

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
}

export function pillarsAt(net: Network, plan: Plan, at: number, turnbacks: readonly string[]): Pillar[] {
  const step = plan.steps.findLast((s) => s.at <= at);
  if (!step) throw new Error(`没有第 ${at} 分钟的资料`);
  return [...step.demand].map(([gate, people]) => {
    const waiting = step.need.get(gate)!;
    const name = net.stations.get(net.platformsAt(gate)[0]!)!.name.replace("Cgc", "CGC"); // 资料里大小写不对
    return { gate, name, turnback: turnbacks.includes(gate), people, byTrain: people - waiting, waiting };
  });
}

/** 这些站占受影响 4 站进站人数的几成 */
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
