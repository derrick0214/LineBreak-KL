/** 掉头的列车和接驳列车，画成一小段亮线。 */
import type { Network } from "../engine/network";
import { trackKey } from "../engine/network";
import type { LngLat, RoutePath, Stretch } from "./geometry";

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

export const runMinutes = (run: Run): number => run.minutes.at(-1)!;

/** 离第一站几分钟的地方，画一列车。length 画得比真车长，远处才看得到。 */
function trainAt(run: Run, minute: number, length: number): LngLat[] {
  const i = Math.max(1, run.minutes.findIndex((m) => m >= minute));
  const f = (minute - run.minutes[i - 1]!) / (run.minutes[i]! - run.minutes[i - 1]!);
  const middle = run.metres[i - 1]! + (run.metres[i]! - run.metres[i - 1]!) * f;
  // 车头不能超出终点站
  const [low, high] = [Math.min(run.metres[0]!, run.metres.at(-1)!), Math.max(run.metres[0]!, run.metres.at(-1)!)];
  const start = Math.max(low, Math.min(high - length, middle - length / 2));
  return run.path.slice(start, Math.min(high, start + length));
}

/** 每班车到第一站，放下人，再开回去。times：几分钟到第一站。 */
export function turningTrains(run: Run, now: number, times: readonly number[], length: number): LngLat[][] {
  const far = runMinutes(run);
  return times.filter((t) => Math.abs(t - now) <= far).map((t) => trainAt(run, Math.abs(t - now), length));
}

/** 接驳列车：开始后每隔几分钟从第一站开出 */
export function shuttleTrains(run: Run, now: number, everyMin: number, length: number): LngLat[][] {
  const out: LngLat[][] = [];
  for (let start = everyMin; start <= now; start += everyMin) {
    if (now - start <= runMinutes(run)) out.push(trainAt(run, now - start, length));
  }
  return out;
}
