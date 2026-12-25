/** 接驳巴士：在断口里来回。样子只是一般的单层巴士，没有用官方涂装。实际走哪条路不知道，所以画在轨道旁边。 */
import { type Block, heading, onVehicle } from "./block";
import { type LngLat, offset, type RoutePath } from "./geometry";
import { NIGHT, type Rgb, type Tone, toward } from "./palette";

/** 去程和回程各走一边，离轨道几米 */
const LANES = { full: 150, empty: 235 };

export interface BusSpot {
  at: LngLat;
  /** 车头朝哪里 */
  facing: [number, number];
  /** 去程载着人，回程是空的 */
  full: boolean;
}

/**
 * 一个站派出的巴士，平均分布在一趟来回里。
 * bearing：镜头方向，巴士画在靠近镜头那一边；scale：镜头近就靠轨道近一点
 */
export function busesOn(
  path: RoutePath, from: number, to: number, count: number, minute: number, cycleMin: number, bearing: number, scale: number,
): BusSpot[] {
  const angle = (bearing * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => {
    const trip = ((minute / cycleMin + i / count) % 1) * 2;
    const full = trip < 1;
    const along = full ? trip : 2 - trip;
    const aside = (full ? LANES.full : LANES.empty) * scale;
    const here = from + (to - from) * along;
    // 往前后各看一点，轨道转弯时车头才不会突然跳
    const ahead = (full ? 1 : -1) * Math.sign(to - from) * 60 * scale;
    return { at: offset(path.at(here), -aside * Math.sin(angle), -aside * Math.cos(angle)), facing: heading(path.at(here - ahead), path.at(here + ahead)), full };
  });
}

const GLASS: Rgb = [22, 34, 48];
const TYRE: Rgb = [16, 20, 28];
const LAMP: Rgb = [255, 250, 225];

/** 一辆巴士：车轮、车身、车窗、挡风玻璃、车头灯和冷气。空车的颜色暗，车窗不亮。 */
export function busBody({ at: middle, facing, full }: BusSpot, scale: number, tone: Tone = NIGHT): Block[] {
  const tall = 86 * scale;
  const at = onVehicle(middle, facing, 165 * scale, 64 * scale);
  /** 一个长方块：前后、左右、上下的范围，都是几成 */
  const box = (back: number, front: number, right: number, left: number, low: number, high: number, color: Rgb): Block => ({
    outline: [at(back, right, low * tall), at(front, right, low * tall), at(front, left, low * tall), at(back, left, low * tall)],
    height: (high - low) * tall,
    color,
  });
  const paint = full ? tone.bus : toward(tone.bus, tone.ground, 0.55);
  const pale = toward(paint, "#ffffff", full ? 0.55 : 0.12);
  const window = full ? tone.busWindow : GLASS;
  return [
    ...[-0.6, 0.62].flatMap((x) => [box(x - 0.11, x + 0.11, -1.05, -0.7, 0, 0.24, TYRE), box(x - 0.11, x + 0.11, 0.7, 1.05, 0, 0.24, TYRE)]),
    box(-1, 1, -1, 1, 0.1, 0.44, paint),
    box(-0.98, 0.97, -0.95, 0.95, 0.44, 0.78, GLASS),
    ...[-0.74, -0.36, 0.02, 0.4].map((x) => box(x - 0.15, x + 0.15, -1, 1, 0.48, 0.74, window)),
    box(0.8, 1.02, -0.88, 0.88, 0.4, 0.78, GLASS),
    box(-1, 1, -1, 1, 0.78, 0.92, paint),
    box(-0.96, 0.94, -0.86, 0.86, 0.92, 0.98, pale),
    box(-0.5, 0.05, -0.5, 0.5, 0.98, 1.1, toward(paint, tone.ground, 0.35)),
    ...[-0.72, 0.72].map((y) => box(1, 1.03, y - 0.16, y + 0.16, 0.2, 0.32, full ? LAMP : pale)),
  ];
}
