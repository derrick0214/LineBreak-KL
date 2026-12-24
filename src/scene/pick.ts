/** 鼠标指着哪一段轨道：直接算距离，不靠显卡，所以每次都一样。 */
import type { Network } from "../engine/network";
import { type LngLat, type Route, trackStretches } from "./geometry";

/** 可以点的一段轨道 */
export interface Segment {
  track: string;
  path: LngLat[];
}

/** 离轨道几格以内都算点中 */
export const REACH = 14;

export function segmentsOf(net: Network, routes: ReadonlyMap<string, Route>): Segment[] {
  return [...trackStretches(net, routes)].map(([track, s]) => ({ track, path: s.route.path.slice(s.from, s.to) }));
}

/** project：经纬度变成画面上的位置。太远就是 null。 */
export function nearestTrack(
  segments: readonly Segment[],
  project: (at: LngLat) => readonly number[],
  x: number,
  y: number,
  reach = REACH,
): string | null {
  let best = reach * reach;
  let found: string | null = null;
  for (const { track, path } of segments) {
    let [ax, ay] = project(path[0]!) as [number, number];
    for (let i = 1; i < path.length; i++) {
      const [bx, by] = project(path[i]!) as [number, number];
      const [dx, dy] = [bx - ax, by - ay];
      const size = dx * dx + dy * dy;
      const f = size > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / size)) : 0;
      const d = (x - ax - f * dx) ** 2 + (y - ay - f * dy) ** 2;
      if (d < best) {
        best = d;
        found = track;
      }
      [ax, ay] = [bx, by];
    }
  }
  return found;
}
