/** 列车和巴士都用一块一块拼成。 */
import { type LngLat, offset } from "./geometry";
import type { Rgb } from "./palette";

/** 车身的一块：从 outline 的高度往上长 height 米 */
export interface Block {
  outline: [number, number, number][];
  height: number;
  color: Rgb;
}

/** 从 a 指向 b 的方向，长度是 1 */
export function heading(a: LngLat, b: LngLat): [number, number] {
  const [dx, dy] = [(b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]];
  const size = Math.hypot(dx, dy) || 1;
  return [dx / size, dy / size];
}

/** 车身上的位置。along：-1 车尾，1 车头；side：-1 右边，1 左边；up：几米高。aside：整辆车往左移几米 */
export const onVehicle = (middle: LngLat, [ex, ey]: readonly [number, number], long: number, wide: number, aside = 0) =>
  (along: number, side: number, up: number): [number, number, number] => {
    const [x, y] = [(along * long) / 2, (side * wide) / 2 + aside];
    return [...offset(middle, ex * x - ey * y, ey * x + ex * y), up];
  };
