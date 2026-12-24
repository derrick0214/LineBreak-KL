/** 接驳巴士：在断口两边来回的小方块。实际走哪条路不知道，所以画在轨道旁边。 */
import { type LngLat, offset, type RoutePath } from "./geometry";

/** 去程和回程各走一边，离轨道几米 */
const LANES = { full: 150, empty: 235 };

export interface BusSpot {
  at: LngLat;
  /** 去程载着人，回程是空的 */
  full: boolean;
}

/** 一个站派出的巴士，平均分布在一趟来回里 */
export function busesOn(path: RoutePath, from: number, to: number, count: number, minute: number, cycleMin: number): BusSpot[] {
  return Array.from({ length: count }, (_, i) => {
    const trip = ((minute / cycleMin + i / count) % 1) * 2;
    const full = trip < 1;
    const along = full ? trip : 2 - trip;
    return { at: offset(path.at(from + (to - from) * along), -(full ? LANES.full : LANES.empty), 0), full };
  });
}
