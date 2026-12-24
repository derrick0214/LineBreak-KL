/** 掉头的列车和接驳列车，画成一小段亮线。 */
import type { Network } from "../engine/network";
import { trackKey } from "../engine/network";
import type { LngLat, RoutePath, Stretch } from "./geometry";

/** 画得比真车长，远处才看得到 */
const TRAIN_METRES = 260;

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

/** 离第一站几分钟的地方，画一列车 */
function trainAt(run: Run, minute: number): LngLat[] {
  const i = Math.max(1, run.minutes.findIndex((m) => m >= minute));
  const f = (minute - run.minutes[i - 1]!) / (run.minutes[i]! - run.minutes[i - 1]!);
  const middle = run.metres[i - 1]! + (run.metres[i]! - run.metres[i - 1]!) * f;
  // 车头不能超出终点站
  const [low, high] = [Math.min(run.metres[0]!, run.metres.at(-1)!), Math.max(run.metres[0]!, run.metres.at(-1)!)];
  const start = Math.min(high - TRAIN_METRES, Math.max(low, middle - TRAIN_METRES / 2));
  return run.path.slice(start, start + TRAIN_METRES);
}

/** 每隔几分钟有一班车到第一站，放下人，再开回去 */
export function turningTrains(run: Run, now: number, everyMin: number): LngLat[][] {
  const out: LngLat[][] = [];
  const far = runMinutes(run);
  for (let k = Math.ceil((now - far) / everyMin); k * everyMin <= now + far; k++) {
    out.push(trainAt(run, Math.abs(k * everyMin - now)));
  }
  return out;
}

/** 接驳列车：8 点后每隔几分钟从第一站开出 */
export function shuttleTrains(run: Run, now: number, everyMin: number): LngLat[][] {
  const out: LngLat[][] = [];
  for (let start = everyMin; start <= now; start += everyMin) {
    if (now - start <= runMinutes(run)) out.push(trainAt(run, now - start));
  }
  return out;
}
