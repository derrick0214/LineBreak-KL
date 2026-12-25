/** Shuttle buses going back and forth across the break. They look like an ordinary single-decker without any official livery. The real route is unknown, so they are drawn beside the track. */
import { type Block, heading, onVehicle } from "./block";
import { type LngLat, offset, type RoutePath } from "./geometry";
import { NIGHT, type Rgb, type Tone, toward } from "./palette";

/** Outbound and return buses keep to their own side, this many metres from the track */
const LANES = { full: 150, empty: 235 };

export interface BusSpot {
  at: LngLat;
  /** Which way the bus faces */
  facing: [number, number];
  /** Outbound buses carry people, returning ones are empty */
  full: boolean;
}

/**
 * The buses sent by one station, spread evenly over a round trip.
 * bearing: camera direction, buses are drawn on the side near the camera. scale: closer to the track when the camera is close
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
    // Look slightly ahead and behind, so the bus does not turn suddenly in a curve
    const ahead = (full ? 1 : -1) * Math.sign(to - from) * 60 * scale;
    return { at: offset(path.at(here), -aside * Math.sin(angle), -aside * Math.cos(angle)), facing: heading(path.at(here - ahead), path.at(here + ahead)), full };
  });
}

const GLASS: Rgb = [22, 34, 48];
const TYRE: Rgb = [16, 20, 28];
const LAMP: Rgb = [255, 250, 225];

/** A bus: wheels, body, windows, windscreen, headlights and air conditioning. Empty buses are darker with unlit windows. */
export function busBody({ at: middle, facing, full }: BusSpot, scale: number, tone: Tone = NIGHT): Block[] {
  const tall = 86 * scale;
  const at = onVehicle(middle, facing, 165 * scale, 64 * scale);
  /** A box: its range front to back, side to side and bottom to top, as fractions */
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
