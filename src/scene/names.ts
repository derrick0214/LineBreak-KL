/** 断口附近其他路线的名字放哪里：选看得到、又不会撞到别的字的地方。 */
import { type Camera, type Safe, type Size, viewportOf } from "./camera";
import type { LngLat, Route } from "./geometry";

export interface LineName {
  line: string;
  name: string;
  color: string;
  at: LngLat;
}

/** 远处地名：会撞到别的字就不放。回传放得下的，和它们占掉的地方。 */
export function placeNames<T extends { name: string; at: LngLat }>(places: readonly T[], camera: Camera, size: Size, safe: Safe, busy: readonly (readonly number[])[]): { shown: T[]; boxes: number[][] } {
  const screen = viewportOf(camera, size);
  const shown: T[] = [];
  const boxes: number[][] = [];
  for (const p of places) {
    const [x, y] = screen.project(p.at) as [number, number];
    const half = p.name.length * 4.2 + 30;
    const box = [x - half, y - 12, x + half, y + 26]; // 两边多留一点，不贴着别的字
    if (box[0]! < 16 || box[1]! < 64 || box[2]! > size.width - safe.right + 100 || box[3]! > size.height - safe.bottom) continue;
    if ([...busy, ...boxes].some((o) => box[0]! < o[2]! && o[0]! < box[2]! && box[1]! < o[3]! && o[1]! < box[3]!)) continue;
    shown.push(p);
    boxes.push(box);
  }
  return { shown, boxes };
}

/** 每隔几米看一个地方 */
const STEP = 180;

/** busy：已经有东西的地方，画面上的 [左, 上, 右, 下] */
export function lineNames(routes: Iterable<Route>, camera: Camera, size: Size, safe: Safe, busy: readonly (readonly number[])[], focus: readonly [number, number]): LineName[] {
  const screen = viewportOf(camera, size);
  const taken = [...busy];
  const out: LineName[] = [];
  for (const { line, name, color, path } of routes) {
    const [w, h] = [name.length * 8.5 + 20, 24];
    let best: { at: LngLat; box: number[]; far: number } | null = null;
    for (let m = 0; m <= path.length; m += STEP) {
      const at = path.at(m);
      const [x, y] = screen.project(at) as [number, number];
      const box = [x + 8, y - h - 6, x + 8 + w, y - 6];
      const inside = box[0]! > 16 && box[1]! > 76 && box[2]! < size.width - safe.right + 60 && box[3]! < size.height - safe.bottom + 40;
      if (!inside || taken.some((o) => box[0]! < o[2]! && o[0]! < box[2]! && box[1]! < o[3]! && o[1]! < box[3]!)) continue;
      const far = Math.hypot(x - focus[0], y - focus[1]);
      if (!best || far < best.far) best = { at, box, far };
    }
    if (!best) continue;
    taken.push(best.box);
    out.push({ line, name, color, at: best.at });
  }
  return out;
}
