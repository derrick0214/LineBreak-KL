/** 掉头的列车和接驳列车，这一刻各在哪里。样子在 lrt.ts。 */
import type { Network } from "../engine/network";
import { trackKey } from "../engine/network";
import type { RoutePath, Stretch } from "./geometry";
import type { Train } from "./lrt";

/** 一串车站：离第一站几分钟、在路线上第几米 */
export interface Run {
  path: RoutePath;
  minutes: number[];
  metres: number[];
}

export function runAlong(net: Network, stretches: ReadonlyMap<string, Stretch>, stations: readonly string[]): Run {
  const minutes = [0];
  const metres: number[] = [];
  let path: RoutePath | undefined;
  for (let i = 0; i + 1 < stations.length; i++) {
    const key = trackKey(stations[i]!, stations[i + 1]!);
    const s = stretches.get(key);
    if (!s) throw new Error(`${stations[i]} 和 ${stations[i + 1]} 之间没有轨道`);
    const [start, end] = net.tracks.get(key)![0] === stations[i] ? [s.from, s.to] : [s.to, s.from];
    if (i === 0) metres.push(start);
    metres.push(end);
    minutes.push(minutes[i]! + net.trackMinutes.get(key)!);
    path = s.route.path;
  }
  if (!path) throw new Error("至少要有两个站");
  return { path, minutes, metres };
}

/**
 * 接驳列车：资料只写两端时，补上中间的站，来回各一条。
 * 换乘站在几条线上都有月台，所以要先找两端都有月台的那条线。lines：断口经过的线。
 */
export function shuttleRuns(net: Network, stretches: ReadonlyMap<string, Stretch>, gates: readonly string[], lines: readonly string[]): Run[] {
  for (const line of lines) {
    const ids = [...net.stations.values()].filter((s) => s.line === line).map((s) => s.id);
    const [i, j] = [gates[0]!, gates.at(-1)!].map((g) => ids.findIndex((id) => net.gateOf(id) === g)) as [number, number];
    if (i < 0 || j < 0 || i === j) continue;
    const between = ids.slice(Math.min(i, j), Math.max(i, j) + 1);
    return [between, [...between].reverse()].map((list) => runAlong(net, stretches, list));
  }
  return [];
}

export const runMinutes = (run: Run): number => run.minutes.at(-1)!;

/** 离第一站几分钟的地方，画一列车。room：在第一站要停在几米外，才不会插进人柱。 */
function trainAt(run: Run, minute: number, length: number, room: number, leaving: boolean): Train {
  const i = Math.max(1, run.minutes.findIndex((m) => m >= minute));
  const f = (minute - run.minutes[i - 1]!) / (run.minutes[i]! - run.minutes[i - 1]!);
  const middle = run.metres[i - 1]! + (run.metres[i]! - run.metres[i - 1]!) * f;
  // 车头不能超出终点站
  const [first, last] = [run.metres[0]!, run.metres.at(-1)!];
  const [low, high] = first < last ? [first + room, last] : [last, first - room];
  const start = Math.max(low, Math.min(high - length, middle - length / 2));
  return { path: run.path, from: start, length: Math.min(length, high - start), way: first < last === leaving ? 1 : -1, away: Math.abs(middle - first) };
}

/** 每班车到第一站，放下人，再开回去。times：几分钟到第一站。 */
export function turningTrains(run: Run, now: number, times: readonly number[], length: number, room: number): Train[] {
  const far = runMinutes(run);
  return times.filter((t) => Math.abs(t - now) <= far).map((t) => trainAt(run, Math.abs(t - now), length, room, t < now));
}

/** 接驳列车：开始后每隔几分钟从第一站开出 */
export function shuttleTrains(run: Run, now: number, everyMin: number, length: number): Train[] {
  const out: Train[] = [];
  for (let start = everyMin; start <= now; start += everyMin) {
    if (now - start <= runMinutes(run)) out.push(trainAt(run, now - start, length, 0, true));
  }
  return out;
}
