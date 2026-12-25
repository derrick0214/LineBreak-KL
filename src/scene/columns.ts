/** 立体的部分：柱身、发亮的柱顶、地上的光，和列车折返时的涟漪。 */
import type { Layer } from "@deck.gl/core";
import { ColumnLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { LngLat } from "./geometry";
import type { Rgb, Tone } from "./palette";

/** 一根柱子：下面是接驳列车载走的，上面是还在等的（几米高） */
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
  /** 0 = 列车刚到，1 = 散完 */
  age: number;
}

/** 圆有多大（柱子半径的几倍）、多淡 */
const GLOW = [[1.7, 34], [2.4, 20], [3.3, 12], [4.4, 7]] as const;
const SLICES = 9;
/** 看得透，也不挡住里面的光点 */
const SEE_THROUGH = { depthWriteEnabled: false };

export function columns(piles: readonly Pile[], radius: number, opacity: number, tone: Tone): Layer[] {
  const standing = piles.filter((p) => p.carried + p.waiting > 0.5);
  const parts: Part[] = standing.flatMap((p) => [
    { at: p.at, base: 0, height: p.carried, color: tone.carried, alpha: 22 },
    // 切成几截，越上面越亮，像一道往上的光
    ...Array.from({ length: SLICES }, (_, i) => ({ at: p.at, base: p.carried + (p.waiting * i) / SLICES, height: p.waiting / SLICES, color: tone.waiting, alpha: 22 + 95 * ((i + 1) / SLICES) ** 1.6 })),
  ]);
  const ends = standing.flatMap((p) => [
    { at: p.at, z: p.carried, color: tone.carried, alpha: p.carried > 0.5 && p.waiting > 0.5 ? 150 : 0 },
    { at: p.at, z: p.carried + p.waiting, color: tone.waiting, alpha: p.waiting > 0.5 ? 255 : 0 },
  ]);
  const flat = { stroked: false, radiusUnits: "meters" as const, parameters: SEE_THROUGH, opacity };
  const lit = standing.filter((p) => p.waiting > 0.5);
  return [
    // 地上的光：几层很淡的圆叠起来，边缘才是软的
    ...GLOW.map(([size, alpha], i) =>
      new ScatterplotLayer<Pile>({
        ...flat, id: `pile-glow-${i}`, data: lit, getPosition: (p) => p.at, getRadius: radius * size, getFillColor: [...tone.waiting, alpha], updateTriggers: { getRadius: radius },
      }),
    ),
    new ColumnLayer<Part>({
      id: "pile-body", data: parts.filter((p) => p.height > 0.5), getPosition: (p) => [...p.at, p.base], getElevation: (p) => p.height,
      // 载走的人只剩淡淡的玻璃，还在等的才发亮
      getFillColor: (p) => [...p.color, p.alpha], radius: radius * 1.1, diskResolution: 32, extruded: true, opacity, parameters: SEE_THROUGH,
      material: { ambient: 0.9, diffuse: 0.35, shininess: 8, specularColor: [60, 50, 35] },
    }),
    // 两截的交界和柱顶各一圈，看得出切在哪里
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
