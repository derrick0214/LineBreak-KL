/**
 * An LRT train: four cars that bend along the track, slanted noses at both ends, lit windows.
 * Only roughly the right look, without the operator's logo or livery. Larger than a real train so it can be seen from far away.
 */
import { type Block, heading, onVehicle } from "./block";
import type { LngLat, RoutePath } from "./geometry";
import { NIGHT, type Rgb, type Tone } from "./palette";

/** Where the train is on its route */
export interface Train {
  path: RoutePath;
  /** Metres from the start of the route */
  from: number;
  length: number;
  /** Which way it runs: 1 = away from the start. Each direction keeps to its own side so they do not overlap. */
  way: 1 | -1;
  /** Metres from the break. Distant trains are hard to see, so draw them simply and keep playback smooth. */
  away: number;
}

const CARS = 4;
/** Beyond this many metres use the simple version (for a 3 km break) */
const NEAR = 5500;
/** Gap between cars, as a share of a car */
const GAP = 0.05;
/** Three lit windows per car with doors in between */
const WINDOWS = [-0.52, 0, 0.52];

/** From the bottom up: share of the height, and colour. stripe is the colour of the line */
const layersOf = (stripe: Rgb, { body, frame, glass, roof }: Tone["train"]): { from: number; to: number; color: Rgb; inset: number }[] => [
  { from: 0, to: 0.14, color: frame, inset: 0.12 },
  { from: 0.14, to: 0.36, color: body, inset: 0 },
  { from: 0.36, to: 0.47, color: stripe, inset: 0 },
  { from: 0.47, to: 0.76, color: glass, inset: 0.04 },
  { from: 0.76, to: 0.9, color: body, inset: 0 },
  { from: 0.9, to: 1, color: roof, inset: 0.2 },
];

export function lrt({ path, from, length, way, away }: Train, stripe: Rgb, scale: number, tone: Tone = NIGHT): Block[] {
  const { body, frame, glass, window, roof } = tone.train;
  const width = 60 * scale;
  /** Runs on the left in its own direction */
  const aside = way * 36 * scale;
  const tall = 72 * scale;
  const plain = away > NEAR * scale;
  const car = length / (CARS + GAP * (CARS - 1));
  const blocks: Block[] = [];
  for (let i = 0; i < CARS; i++) {
    const start = from + i * car * (1 + GAP);
    const [a, b] = [path.at(start), path.at(start + car)];
    const middle: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const at = onVehicle(middle, heading(a, b), car, width, aside);
    const [back, front] = [i === 0, i === CARS - 1];
    /** lean: the slanted nose, further back the higher it gets */
    const outline = (inset: number, lean: number, up: number) => {
      const w = 1 - inset;
      const tip = 1 - inset * 0.4 - lean * 0.2;
      return [
        ...(front ? [at(0.78, -w, up), at(tip, -w * 0.58, up), at(tip, w * 0.58, up), at(0.78, w, up)] : [at(1 - inset * 0.2, -w, up), at(1 - inset * 0.2, w, up)]),
        ...(back ? [at(-0.78, w, up), at(-tip, w * 0.58, up), at(-tip, -w * 0.58, up), at(-0.78, -w, up)] : [at(-1 + inset * 0.2, w, up), at(-1 + inset * 0.2, -w, up)]),
      ];
    };
    if (plain) {
      blocks.push({ outline: outline(0, 0.2, 0), height: 0.5 * tall, color: body }, { outline: outline(0.03, 0.4, 0.5 * tall), height: 0.25 * tall, color: window }, { outline: outline(0.04, 0.8, 0.75 * tall), height: 0.25 * tall, color: roof });
      continue;
    }
    for (const l of layersOf(stripe, tone.train)) blocks.push({ outline: outline(l.inset, l.from, l.from * tall), height: (l.to - l.from) * tall, color: l.color });
    for (const x of WINDOWS) {
      const half = 0.19;
      blocks.push({ outline: [at(x - half, -0.99, 0.5 * tall), at(x + half, -0.99, 0.5 * tall), at(x + half, 0.99, 0.5 * tall), at(x - half, 0.99, 0.5 * tall)], height: 0.23 * tall, color: window });
    }
    // The windscreen, and the air conditioning on the roof
    for (const [is, way] of [[front, 1], [back, -1]] as const) {
      if (is) blocks.push({ outline: [at(way * 0.7, -0.99, 0.46 * tall), at(way * 0.93, -0.6, 0.46 * tall), at(way * 0.93, 0.6, 0.46 * tall), at(way * 0.7, 0.99, 0.46 * tall)], height: 0.31 * tall, color: glass });
    }
    for (const x of [-0.4, 0.4]) {
      blocks.push({ outline: [at(x - 0.16, -0.42, tall), at(x + 0.16, -0.42, tall), at(x + 0.16, 0.42, tall), at(x - 0.16, 0.42, tall)], height: 0.09 * tall, color: frame });
    }
  }
  return blocks;
}
