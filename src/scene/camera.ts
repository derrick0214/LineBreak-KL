/** 镜头：从整个 KL 飞到断口。 */
import type { LngLat } from "./geometry";

export interface Camera {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
}

const CITY: Camera = { center: [101.643, 3.083], zoom: 11.62, pitch: 50, bearing: 52 };
/** 从西边望过去：Lembah Subang 在左，Subang Jaya 在右，市中心在远处 */
const BREAK: Camera = { center: [101.6045, 3.1025], zoom: 13.55, pitch: 54, bearing: 90 };
/** 手机上文字占了下半边，镜头往西移，人柱就会往上 */
const BREAK_ON_PHONE: Camera = { ...BREAK, center: [101.58, 3.099] };

/** 开场时慢慢转，画面才不会死 */
const DRIFT_PER_SECOND = 0.7;

/** 面板打开时，画面往左让开几度 */
const MAKE_ROOM = 0.0068;

/** room：0 = 面板没开，1 = 开着 */
export function cameraAt(t: number, fly: number, room: number, width: number, height: number): Camera {
  const to = width < 700 ? BREAK_ON_PHONE : BREAK;
  const mix = (a: number, b: number) => a + (b - a) * fly;
  return {
    center: [mix(CITY.center[0], to.center[0]), mix(CITY.center[1], to.center[1]) - (width < 900 ? 0 : MAKE_ROOM * room)],
    // 屏幕小就拉远，四根人柱都要看得到
    zoom: mix(CITY.zoom, to.zoom) + Math.log2(Math.max(0.35, Math.min(width / 1920, height / 1080))),
    pitch: mix(CITY.pitch, to.pitch),
    bearing: mix(CITY.bearing + Math.min(t, 15) * DRIFT_PER_SECOND, to.bearing),
  };
}
