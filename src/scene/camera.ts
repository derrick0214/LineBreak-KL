/** 镜头：从整个 KL 俯冲到断口。每次都算好，让断口和柱子落在文字和面板以外的空位。 */
import { WebMercatorViewport } from "@deck.gl/core";
import type { LngLat } from "./geometry";

export interface Camera {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
}

export interface Size {
  width: number;
  height: number;
}

/** 四边要留给文字和面板几格 */
export interface Safe {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Point = [lng: number, lat: number, metres: number];

/** 看整个 KL 的角度 */
export const CITY_LOOK = { pitch: 50, bearing: 52 };
/** 看整个马来西亚半岛：正北朝上，大家才认得出形状 */
export const NATION_LOOK = { pitch: 12, bearing: 0 };
export const PENINSULA_TIPS: Point[] = [[100.12, 6.72, 0], [102.25, 6.24, 0], [103.46, 4.4, 0], [104.28, 1.36, 0], [103.5, 1.27, 0], [100.18, 5.45, 0]];

/** 看断口时拉得很斜，柱子才像从地上长出来 */
export const LOW_PITCH = 60;

const MOST_ZOOM = 15.2;

export const viewportOf = ({ center: [longitude, latitude], zoom, pitch, bearing }: Camera, size: Size): WebMercatorViewport =>
  new WebMercatorViewport({ ...size, longitude, latitude, zoom, pitch, bearing });

/** 找一个镜头，让所有点刚好放进空位 */
export function fitCamera(points: readonly Point[], look: { pitch: number; bearing: number }, size: Size, safe: Safe): Camera {
  const mean = (i: 0 | 1) => points.reduce((n, p) => n + p[i], 0) / points.length;
  let camera: Camera = { center: [mean(0), mean(1)], zoom: 12, ...look };
  const room = { width: Math.max(80, size.width - safe.left - safe.right), height: Math.max(80, size.height - safe.top - safe.bottom) };
  for (let i = 0; i < 24; i++) {
    const view = viewportOf(camera, size);
    const seen = points.map((p) => view.project(p) as [number, number]);
    const [xs, ys] = [seen.map((p) => p[0]), seen.map((p) => p[1])];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min(room.width / Math.max(1, right - left), room.height / Math.max(1, bottom - top));
    // 先移到中间，再调远近；慢慢来，斜着看才会收敛
    const center = view.unproject([
      size.width / 2 + (left + right) / 2 - (safe.left + room.width / 2),
      size.height / 2 + (top + bottom) / 2 - (safe.top + room.height / 2),
    ]) as LngLat;
    camera = { ...camera, center: [center[0], center[1]], zoom: Math.min(MOST_ZOOM, camera.zoom + Math.max(-1, Math.min(1, 0.8 * Math.log2(scale)))) };
  }
  return camera;
}

/** 两个镜头之间，f = 0 至 1。转最短的方向；俯冲时终点一直留在画面里，慢慢移到中间。 */
export function between(a: Camera, b: Camera, f: number): Camera {
  if (f <= 0) return a;
  if (f >= 1) return b;
  const mix = (x: number, y: number) => x + (y - x) * f;
  const turn = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180;
  const zoom = mix(a.zoom, b.zoom);
  // 拉近时，同样的距离在画面上会变大，所以中心要走得更快
  const left = (1 - f) * 2 ** (a.zoom - zoom);
  return {
    center: [b.center[0] + (a.center[0] - b.center[0]) * left, b.center[1] + (a.center[1] - b.center[1]) * left],
    zoom,
    pitch: mix(a.pitch, b.pitch),
    bearing: a.bearing + turn * f,
  };
}
