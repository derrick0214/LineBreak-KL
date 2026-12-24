export type Rgb = [number, number, number];

/** 夜色 */
export const NIGHT = {
  ground: "#122033",
  water: "#0b1625",
  street: "#1a2b41",
  highway: "#20344d",
  building: "#22364f",
};

/** 等巴士的人：路灯的琥珀色 */
export const WAITING: Rgb = [255, 190, 92];
/** 被接驳列车载走的人 */
export const CARRIED: Rgb = [150, 178, 203];
/** 车上的人 */
export const RIDING: Rgb = [236, 214, 178];
/** 改搭其他线的人 */
export const REROUTED: Rgb = [198, 240, 108];
/** 人工驾驶、列车慢的路段 */
export const SLOW: Rgb = [226, 232, 240];
/** 没有资料的线 */
export const UNKNOWN: Rgb = [52, 68, 90];
/** 巴士 */
export const BUS: Rgb = [122, 224, 190];
/** 掉头的列车 */
export const TRAIN: Rgb = [255, 255, 255];
/** 红色只留给断口 */
export const BREAK: Rgb = [255, 59, 48];
export const VOID: Rgb = [0, 0, 0];

/** 官方颜色调暗：先褪一半颜色，再混进夜色里 */
export function dimmed(hex: string, keep: number): Rgb {
  const n = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  const grey = 0.3 * n(hex, 0) + 0.59 * n(hex, 1) + 0.11 * n(hex, 2);
  return [0, 1, 2].map((i) => Math.round(((n(hex, i) + grey) / 2) * keep + n(NIGHT.ground, i) * (1 - keep))) as Rgb;
}
