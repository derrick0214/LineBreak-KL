/** 一场断线的舞台：断口有多长，柱子要画多高，镜头要看到哪些点。 */
import type { Network } from "../engine/network";
import type { Day } from "../story/incident";
import type { Point } from "./camera";
import { type LngLat, metresBetween, type Route, trackStretches } from "./geometry";

/** 最高的柱子是断口长度的几成；断口很长时，不高过这么多米 */
const TALL = 0.75;
const TALLEST = 2400;

export interface Stage {
  /** 镜头一定要看到的点：断口、每根柱子的底和顶 */
  points: Point[];
  /** 每根柱子最高时的顶 */
  tops: ReadonlyMap<string, Point>;
  /** 柱子里一个人占几米高。一场只用一个比例，所以同一场的柱子可以比高低。 */
  metresPerPerson: number;
  /** 列车、柱子、巴士画多大：断口 3 公里是 1 */
  scale: number;
}

export function stageOf(net: Network, routes: ReadonlyMap<string, Route>, day: Day): Stage {
  const placeOf = (gate: string): LngLat => {
    const s = net.stations.get(net.platformsAt(gate)[0]!)!;
    return [s.lon, s.lat];
  };
  const stretches = trackStretches(net, routes);
  const ground = [...day.closed].flatMap((k) => {
    const { route, from, to } = stretches.get(k)!;
    return route.path.slice(from, to);
  });
  const length = Math.max(...ground.flatMap((a) => ground.map((b) => metresBetween(a, b))));

  // 方向比例可以调，所以三种都看，柱子变高时也不会出界
  const { cityShare } = day.limits;
  const heights = [day.defaults.cityShare, ...cityShare].map((share) => tallest(day, share));
  const metresPerPerson = Math.min(TALL * length, TALLEST) / Math.max(1, ...heights[0]!.values());
  const points: Point[] = ground.map((p) => [...p, 0]);
  const tops = new Map([...day.mainStop.keys()].map((gate): [string, Point] => [gate, [...placeOf(gate), Math.max(...heights.map((h) => h.get(gate) ?? 0)) * metresPerPerson]]));
  points.push(...tops.values());
  return { points, tops, metresPerPerson, scale: Math.min(1.3, Math.max(0.35, (length / 3000) ** 0.75)) };
}

/** 每个站最多会有几人：有放人那一章就看那一小时，没有就看派车时在等的人 */
function tallest(day: Day, cityShare: number): Map<string, number> {
  const settings = { ...day.defaults, cityShare };
  if (day.chapters.some((c) => c.kind === "setdown")) return new Map(day.peak(settings).pillars.map((p) => [p.gate, p.people]));
  const { steps } = day.dispatch(settings).plan;
  return new Map([...day.mainStop.keys()].map((g) => [g, Math.max(0, ...steps.map((s) => s.backlog.get(g) ?? 0))]));
}
