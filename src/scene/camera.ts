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
  /** 从哪里飞过来；不填就是从整个 KL */
  from?: Camera | undefined;
}

export function cameraAt(story: Story, { t, fly, room, back, width, height, from }: View): Camera {
  const { camera: to, phoneShift, panelShift } = story;
  // 屏幕小就拉远，所有人柱都要看得到
  const fit = Math.log2(Math.max(0.35, Math.min(width / 1920, height / 1080)));
  const start = from ?? { ...CITY, zoom: CITY.zoom + fit, bearing: CITY.bearing + Math.min(t, 15) * DRIFT_PER_SECOND };
  const mix = (a: number, b: number) => a + (b - a) * fly;
  const shift = (i: 0 | 1) => to.center[i] + (width < 700 ? phoneShift[i] : 0) + (width < 900 ? 0 : panelShift[i] * room);
  // 转最短的方向
  const turn = ((((to.bearing - start.bearing) % 360) + 540) % 360) - 180;
  return {
    center: [mix(start.center[0], shift(0)), mix(start.center[1], shift(1))],
    zoom: mix(start.zoom, to.zoom + fit) - back,
    pitch: mix(start.pitch, to.pitch),
    bearing: start.bearing + turn * fly,
  };
}
