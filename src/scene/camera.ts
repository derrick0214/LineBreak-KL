/** The camera: dives from all of KL to the break. Worked out each time so the break and the columns land in the space left by the text and the panel. */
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

/** Pixels to keep free for text and panel on each side */
export interface Safe {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Point = [lng: number, lat: number, metres: number];

/** The angle for looking at all of KL */
export const CITY_LOOK = { pitch: 50, bearing: 52 };
/** The whole peninsula with north up, so people recognise its shape */
export const NATION_LOOK = { pitch: 12, bearing: 0 };
export const PENINSULA_TIPS: Point[] = [[100.12, 6.72, 0], [102.25, 6.24, 0], [103.46, 4.4, 0], [104.28, 1.36, 0], [103.5, 1.27, 0], [100.18, 5.45, 0]];

/** Tilted low when looking at the break, so the columns seem to grow from the ground */
export const LOW_PITCH = 60;

const MOST_ZOOM = 15.2;

export const viewportOf = ({ center: [longitude, latitude], zoom, pitch, bearing }: Camera, size: Size): WebMercatorViewport =>
  new WebMercatorViewport({ ...size, longitude, latitude, zoom, pitch, bearing });

/** Finds a camera that just fits every point into the free space */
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
    // Centre first, then zoom. Go slowly, or a tilted view will not settle
    const center = view.unproject([
      size.width / 2 + (left + right) / 2 - (safe.left + room.width / 2),
      size.height / 2 + (top + bottom) / 2 - (safe.top + room.height / 2),
    ]) as LngLat;
    camera = { ...camera, center: [center[0], center[1]], zoom: Math.min(MOST_ZOOM, camera.zoom + Math.max(-1, Math.min(1, 0.8 * Math.log2(scale)))) };
  }
  return camera;
}

/** Between two cameras, f = 0 to 1. Turns the short way. During a dive the target stays on screen and drifts to the centre. */
export function between(a: Camera, b: Camera, f: number): Camera {
  if (f <= 0) return a;
  if (f >= 1) return b;
  const mix = (x: number, y: number) => x + (y - x) * f;
  const turn = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180;
  const zoom = mix(a.zoom, b.zoom);
  // The same distance looks larger when zoomed in, so the centre has to move faster
  const left = (1 - f) * 2 ** (a.zoom - zoom);
  return {
    center: [b.center[0] + (a.center[0] - b.center[0]) * left, b.center[1] + (a.center[1] - b.center[1]) * left],
    zoom,
    pitch: mix(a.pitch, b.pitch),
    bearing: a.bearing + turn * f,
  };
}
