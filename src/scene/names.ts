/** Where to put the names of other lines near the break: visible, and not touching other labels. */
import { type Camera, type Safe, type Size, viewportOf } from "./camera";
import type { LngLat, Route } from "./geometry";

export interface LineName {
  line: string;
  name: string;
  color: string;
  at: LngLat;
  /** Where it is on screen once the camera stops */
  box: readonly number[];
}

/** Metres between the places to try */
const STEP = 180;

/** busy: places already taken, [left, top, right, bottom] on screen. avoid: stay out if possible, use it only if the whole line is inside. */
export function lineNames(routes: Iterable<Route>, camera: Camera, size: Size, safe: Safe, busy: readonly (readonly number[])[], focus: readonly [number, number], avoid: readonly number[] | null = null): LineName[] {
  const screen = viewportOf(camera, size);
  const taken = [...busy];
  const out: LineName[] = [];
  for (const { line, name, color, path } of routes) {
    const [w, h] = [name.length * 8.5 + 46, 30]; // including the edge of the pill
    let best: { at: LngLat; box: number[]; far: number } | null = null;
    for (let m = 0; m <= path.length; m += STEP) {
      const at = path.at(m);
      const [x, y] = screen.project(at) as [number, number];
      const box = [x + 2, y - h - 6, x + 2 + w, y - 4];
      const inside = box[0]! > 16 && box[1]! > 76 && box[2]! < size.width - safe.right + 60 && box[3]! < size.height - safe.bottom + 40;
      if (!inside || taken.some((o) => box[0]! < o[2]! && o[0]! < box[2]! && box[1]! < o[3]! && o[1]! < box[3]!)) continue;
      const covers = avoid && box[0]! < avoid[2]! && avoid[0]! < box[2]! && box[1]! < avoid[3]! && avoid[1]! < box[3]!;
      const far = Math.hypot(x - focus[0], y - focus[1]) + (covers ? 1e5 : 0);
      if (!best || far < best.far) best = { at, box, far };
    }
    if (!best) continue;
    taken.push(best.box);
    out.push({ line, name, color, at: best.at, box: best.box });
  }
  return out;
}
