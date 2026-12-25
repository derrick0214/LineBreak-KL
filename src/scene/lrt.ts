/**
 * 一列 LRT：四节车厢沿着轨道转弯，头尾两节是斜车头，车窗亮着灯。
 * 只画大概的样子，没有用营运公司的标志和涂装。画得比真车大，远处才看得到。
 */
import { type LngLat, offset, type RoutePath } from "./geometry";
import type { Rgb } from "./palette";

/** 列车在路线上哪里 */
export interface Train {
  path: RoutePath;
  /** 离路线起点几米 */
  from: number;
  length: number;
  /** 往哪边开：1 = 离起点越来越远。两个方向各走一边，才不会叠在一起。 */
  way: 1 | -1;
  /** 离断口几米。远的看不清，画简单一点，画面才不会卡。 */
  away: number;
}

/** 车身的一块：从 base 米高往上长 height 米 */
export interface Block {
  outline: [number, number, number][];
  height: number;
  color: Rgb;
}

const CARS = 4;
/** 几米以外画简单的（断口 3 公里时） */
const NEAR = 5500;
/** 车厢之间的缝，是一节车厢的几成 */
const GAP = 0.05;
/** 每节车厢三段亮着的车窗，中间是车门 */
const WINDOWS = [-0.52, 0, 0.52];

const BODY: Rgb = [222, 230, 240];
const FRAME: Rgb = [58, 70, 88];
const GLASS: Rgb = [30, 42, 60];
const LIT: Rgb = [255, 221, 150];
const ROOF: Rgb = [176, 190, 208];

/** 从下往上：高度占车高几成、颜色。stripe 是那条线的颜色 */
const layersOf = (stripe: Rgb): { from: number; to: number; color: Rgb; inset: number }[] => [
  { from: 0, to: 0.14, color: FRAME, inset: 0.12 },
  { from: 0.14, to: 0.36, color: BODY, inset: 0 },
  { from: 0.36, to: 0.47, color: stripe, inset: 0 },
  { from: 0.47, to: 0.76, color: GLASS, inset: 0.04 },
  { from: 0.76, to: 0.9, color: BODY, inset: 0 },
  { from: 0.9, to: 1, color: ROOF, inset: 0.2 },
];

export function lrt({ path, from, length, way, away }: Train, stripe: Rgb, scale: number): Block[] {
  const width = 60 * scale;
  /** 靠自己方向的左边走 */
  const aside = way * 36 * scale;
  const tall = 72 * scale;
  const plain = away > NEAR * scale;
  const car = length / (CARS + GAP * (CARS - 1));
  const blocks: Block[] = [];
  for (let i = 0; i < CARS; i++) {
    const start = from + i * car * (1 + GAP);
    const [a, b] = [path.at(start), path.at(start + car)];
    const middle: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // 车厢的方向，和它左边的方向
    const squash = Math.cos((middle[1] * Math.PI) / 180);
    const [dx, dy] = [(b[0] - a[0]) * squash, b[1] - a[1]];
    const size = Math.hypot(dx, dy) || 1;
    const [ex, ey] = [dx / size, dy / size];
    /** along：-1 是车尾，1 是车头；side：-1 右边，1 左边 */
    const at = (along: number, side: number, up: number): [number, number, number] => {
      const [x, y] = [(along * car) / 2, (side * width) / 2 + aside];
      return [...offset(middle, ex * x - ey * y, ey * x + ex * y), up];
    };
    const [back, front] = [i === 0, i === CARS - 1];
    /** lean：斜车头，越高缩得越多 */
    const outline = (inset: number, lean: number, up: number) => {
      const w = 1 - inset;
      const tip = 1 - inset * 0.4 - lean * 0.2;
      return [
        ...(front ? [at(0.78, -w, up), at(tip, -w * 0.58, up), at(tip, w * 0.58, up), at(0.78, w, up)] : [at(1 - inset * 0.2, -w, up), at(1 - inset * 0.2, w, up)]),
        ...(back ? [at(-0.78, w, up), at(-tip, w * 0.58, up), at(-tip, -w * 0.58, up), at(-0.78, -w, up)] : [at(-1 + inset * 0.2, w, up), at(-1 + inset * 0.2, -w, up)]),
      ];
    };
    if (plain) {
      blocks.push({ outline: outline(0, 0.2, 0), height: 0.5 * tall, color: BODY }, { outline: outline(0.03, 0.4, 0.5 * tall), height: 0.25 * tall, color: LIT }, { outline: outline(0.04, 0.8, 0.75 * tall), height: 0.25 * tall, color: ROOF });
      continue;
    }
    for (const l of layersOf(stripe)) blocks.push({ outline: outline(l.inset, l.from, l.from * tall), height: (l.to - l.from) * tall, color: l.color });
    for (const x of WINDOWS) {
      const half = 0.19;
      blocks.push({ outline: [at(x - half, -0.99, 0.5 * tall), at(x + half, -0.99, 0.5 * tall), at(x + half, 0.99, 0.5 * tall), at(x - half, 0.99, 0.5 * tall)], height: 0.23 * tall, color: LIT });
    }
    // 车头的挡风玻璃，和车顶的冷气
    for (const [is, way] of [[front, 1], [back, -1]] as const) {
      if (is) blocks.push({ outline: [at(way * 0.7, -0.99, 0.46 * tall), at(way * 0.93, -0.6, 0.46 * tall), at(way * 0.93, 0.6, 0.46 * tall), at(way * 0.7, 0.99, 0.46 * tall)], height: 0.31 * tall, color: GLASS });
    }
    for (const x of [-0.4, 0.4]) {
      blocks.push({ outline: [at(x - 0.16, -0.42, tall), at(x + 0.16, -0.42, tall), at(x + 0.16, 0.42, tall), at(x - 0.16, 0.42, tall)], height: 0.09 * tall, color: FRAME });
    }
  }
  return blocks;
}
