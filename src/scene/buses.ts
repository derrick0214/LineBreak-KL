/** 接驳巴士：在断口里来回的小方块。实际走哪条路不知道，所以画在轨道旁边。 */
import { type LngLat, offset, type RoutePath } from "./geometry";

/** 去程和回程各走一边，离轨道几米 */
const LANES = { full: 150, empty: 235 };

export interface BusSpot {
  at: LngLat;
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
    return { at: offset(path.at(from + (to - from) * along), -aside * Math.sin(angle), -aside * Math.cos(angle)), full };
  });
}
