/** Trains and buses are both built from blocks. */
import { type LngLat, offset } from "./geometry";
import type { Rgb } from "./palette";

/** One block of a vehicle: starts at the height of outline and rises height metres */
export interface Block {
  outline: [number, number, number][];
  height: number;
  color: Rgb;
}

/** Direction from a to b, length 1 */
export function heading(a: LngLat, b: LngLat): [number, number] {
  const [dx, dy] = [(b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]];
  const size = Math.hypot(dx, dy) || 1;
  return [dx / size, dy / size];
}

/** A position on the vehicle. along: -1 back, 1 front. side: -1 right, 1 left. up: metres above ground. aside: metres the whole vehicle moves left */
export const onVehicle = (middle: LngLat, [ex, ey]: readonly [number, number], long: number, wide: number, aside = 0) =>
  (along: number, side: number, up: number): [number, number, number] => {
    const [x, y] = [(along * long) / 2, (side * wide) / 2 + aside];
    return [...offset(middle, ex * x - ey * y, ey * x + ex * y), up];
  };
