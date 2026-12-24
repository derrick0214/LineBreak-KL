/** 镜头：从整个 KL 飞到断口。 */
import type { Story } from "../story/stories";
import type { LngLat } from "./geometry";

export interface Camera {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
}

const CITY: Camera = { center: [101.643, 3.083], zoom: 11.62, pitch: 50, bearing: 52 };

/** 开场时慢慢转，画面才不会死 */
const DRIFT_PER_SECOND = 0.7;

interface View {
  t: number;
  fly: number;
  /** 0 = 右边的面板没开，1 = 开着 */
  room: number;
  /** 看转线时往后退：0 至 1 */
  back: number;
  width: number;
  height: number;
}

export function cameraAt(story: Story, { t, fly, room, back, width, height }: View): Camera {
  const { camera: to, phoneShift, panelShift } = story;
  const mix = (a: number, b: number, f = fly) => a + (b - a) * f;
  const shift = (i: 0 | 1) => to.center[i] + (width < 700 ? phoneShift[i] : 0) + (width < 900 ? 0 : panelShift[i] * room);
  // 转最短的方向
  const turn = ((((to.bearing - CITY.bearing) % 360) + 540) % 360) - 180;
  return {
    center: [mix(CITY.center[0], shift(0)), mix(CITY.center[1], shift(1))],
    // 屏幕小就拉远，所有人柱都要看得到
    zoom: mix(CITY.zoom, to.zoom) - back + Math.log2(Math.max(0.35, Math.min(width / 1920, height / 1080))),
    pitch: mix(CITY.pitch, to.pitch),
    bearing: mix(CITY.bearing + Math.min(t, 15) * DRIFT_PER_SECOND, CITY.bearing + turn),
  };
}
