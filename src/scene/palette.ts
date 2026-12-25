export type Rgb = [number, number, number];

/** 夜色。far：看整个半岛时，陆地要跟海分得开 */
export const NIGHT = {
  ground: "#0e1928",
  groundFar: "#1a2f4a",
  water: "#081019",
  border: "#4d6b90",
  street: "#16253a",
  highway: "#1d3049",
  building: "#2a4266",
};

/** 等巴士的人：路灯的琥珀色 */
export const WAITING: Rgb = [255, 190, 92];
/** 被接驳列车载走的人 */
export const CARRIED: Rgb = [150, 178, 203];
/** 车上的人 */
export const RIDING: Rgb = [236, 214, 178];
/** 俯冲之后，其他路线上的人退到背景里 */
export const FAR: Rgb = [112, 140, 176];
/** 改搭其他线的人 */
export const REROUTED: Rgb = [92, 196, 255];
/** 人工驾驶、列车慢的路段 */
export const SLOW: Rgb = [226, 232, 240];
/** 没有资料的线 */
export const UNKNOWN: Rgb = [52, 68, 90];
/** 巴士 */
export const BUS: Rgb = [116, 235, 176];
/** 掉头的列车 */
export const TRAIN: Rgb = [226, 233, 242];
/** 红色只留给断口 */
export const BREAK: Rgb = [255, 59, 48];
export const VOID: Rgb = [0, 0, 0];

/** 列车身上那条线的颜色 */
export const vivid = (hex: string): Rgb => [0, 1, 2].map((i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) as Rgb;

/** 路线的颜色，太暗的（例如 Sri Petaling 的深红）提亮一点，夜里才看得到 */
export function lit(hex: string): Rgb {
  const c = vivid(hex);
  const light = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  const by = Math.max(0, (85 - light) / (255 - light));
  return c.map((x) => Math.round(x + (255 - x) * by)) as Rgb;
}

/** 往另一个颜色靠近几成 */
export const toward = (from: Rgb, hex: string, by: number): Rgb => vivid(hex).map((c, i) => Math.round(from[i]! + (c - from[i]!) * by)) as Rgb;

/** 官方颜色调暗：先褪一半颜色，再混进夜色里 */
export function dimmed(hex: string, keep: number): Rgb {
  const n = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  const grey = 0.3 * n(hex, 0) + 0.59 * n(hex, 1) + 0.11 * n(hex, 2);
  return [0, 1, 2].map((i) => Math.round(((n(hex, i) + grey) / 2) * keep + n(NIGHT.ground, i) * (1 - keep))) as Rgb;
}
