/** Which track the mouse points at: worked out from distances, not by the graphics card, so the result is always the same. */
import type { Network } from "../engine/network";
import { type LngLat, type Route, trackStretches } from "./geometry";

/** A track that can be clicked */
export interface Segment {
  track: string;
  path: LngLat[];
}

/** Within this many pixels of a track counts as on it */
export const REACH = 14;

export function segmentsOf(net: Network, routes: ReadonlyMap<string, Route>): Segment[] {
  return [...trackStretches(net, routes)].map(([track, s]) => ({ track, path: s.route.path.slice(s.from, s.to) }));
}

/** project: from longitude and latitude to a position on screen. null if too far away. */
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
