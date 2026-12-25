/** The solid parts: columns, glowing tops, light on the ground, and ripples when a train turns back. */
import type { Layer } from "@deck.gl/core";
import { ColumnLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { LngLat } from "./geometry";
import type { Rgb, Tone } from "./palette";

/** A column: carried by shuttle trains at the bottom, still waiting on top (in metres) */
export interface Pile {
  at: LngLat;
  carried: number;
  waiting: number;
}

interface Part {
  at: LngLat;
  base: number;
  height: number;
  color: Rgb;
  alpha: number;
}

export interface Ripple {
  at: LngLat;
  /** 0 = the train just arrived, 1 = gone */
  age: number;
}

/** How large the circles are (times the column's radius) and how faint */
const GLOW = [[1.7, 34], [2.4, 20], [3.3, 12], [4.4, 7]] as const;
const SLICES = 9;
/** See-through, and never hides the dots inside */
const SEE_THROUGH = { depthWriteEnabled: false };

export function columns(piles: readonly Pile[], radius: number, opacity: number, tone: Tone): Layer[] {
  const standing = piles.filter((p) => p.carried + p.waiting > 0.5);
  const parts: Part[] = standing.flatMap((p) => [
    { at: p.at, base: 0, height: p.carried, color: tone.carried, alpha: 22 },
    // Cut into slices, brighter towards the top, like light rising
    ...Array.from({ length: SLICES }, (_, i) => ({ at: p.at, base: p.carried + (p.waiting * i) / SLICES, height: p.waiting / SLICES, color: tone.waiting, alpha: 22 + 95 * ((i + 1) / SLICES) ** 1.6 })),
  ]);
  const ends = standing.flatMap((p) => [
    { at: p.at, z: p.carried, color: tone.carried, alpha: p.carried > 0.5 && p.waiting > 0.5 ? 150 : 0 },
    { at: p.at, z: p.carried + p.waiting, color: tone.waiting, alpha: p.waiting > 0.5 ? 255 : 0 },
  ]);
  const flat = { stroked: false, radiusUnits: "meters" as const, parameters: SEE_THROUGH, opacity };
  const lit = standing.filter((p) => p.waiting > 0.5);
  return [
    // Light on the ground: a few very faint circles on top of each other, for a soft edge
    ...GLOW.map(([size, alpha], i) =>
      new ScatterplotLayer<Pile>({
        ...flat, id: `pile-glow-${i}`, data: lit, getPosition: (p) => p.at, getRadius: radius * size, getFillColor: [...tone.waiting, alpha], updateTriggers: { getRadius: radius },
      }),
    ),
    new ColumnLayer<Part>({
      id: "pile-body", data: parts.filter((p) => p.height > 0.5), getPosition: (p) => [...p.at, p.base], getElevation: (p) => p.height,
      // People already carried are only faint glass, people still waiting glow
      getFillColor: (p) => [...p.color, p.alpha], radius: radius * 1.1, diskResolution: 32, extruded: true, opacity, parameters: SEE_THROUGH,
      material: { ambient: 0.9, diffuse: 0.35, shininess: 8, specularColor: [60, 50, 35] },
    }),
    // A ring at the join and one at the top, to show where the column is divided
    new ScatterplotLayer<(typeof ends)[number]>({
      id: "pile-rims", data: ends, getPosition: (p) => [...p.at, p.z], getRadius: radius * 1.1, radiusUnits: "meters",
      filled: false, stroked: true, getLineColor: (p) => [...p.color, p.alpha], getLineWidth: 2, lineWidthUnits: "pixels", opacity, parameters: SEE_THROUGH,
      updateTriggers: { getRadius: radius },
    }),
    new ScatterplotLayer<Pile>({
      ...flat, id: "pile-top", data: lit, getPosition: (p) => [...p.at, p.carried + p.waiting], getRadius: radius * 1.1, getFillColor: (p) => [...tone.crown, 45 + 105 * Math.min(1, (p.carried + p.waiting) / (3 * radius))], updateTriggers: { getRadius: radius },
    }),
  ];
}

export const ripples = (list: readonly Ripple[], radius: number, opacity: number, tone: Tone): Layer =>
  new ScatterplotLayer<Ripple>({
    id: "ripples", data: list as Ripple[], getPosition: (r) => r.at, getRadius: (r) => radius * (1 + 3.4 * r.age),
    getLineColor: (r) => [...tone.mark, 200 * (1 - r.age) ** 2], getLineWidth: 2.5, lineWidthUnits: "pixels", filled: false, stroked: true, opacity,
    parameters: SEE_THROUGH,
  });
