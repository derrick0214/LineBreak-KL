/** The stage for one disruption: how long the break is, how tall to draw the columns, and which points the camera must see. */
import type { Network } from "../engine/network";
import type { Day } from "../story/incident";
import type { Point } from "./camera";
import { type LngLat, metresBetween, type Route, trackStretches } from "./geometry";

/** The tallest column as a share of the break's length, and no taller than this many metres for long breaks */
const TALL = 0.75;
const TALLEST = 2400;

export interface Stage {
  /** Points the camera must see: the break, and the foot and top of every column */
  points: Point[];
  /** The top of each column at its tallest */
  tops: ReadonlyMap<string, Point>;
  /** Metres of column per person. One scale per day, so columns of the same day can be compared. */
  metresPerPerson: number;
  /** Size of trains, columns and buses: 1 for a 3 km break */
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

  // The share heading downtown can be changed, so look at all three and columns never leave the screen
  const { cityShare } = day.limits;
  const heights = [day.defaults.cityShare, ...cityShare].map((share) => tallest(day, share));
  const metresPerPerson = Math.min(TALL * length, TALLEST) / Math.max(1, ...heights[0]!.values());
  const points: Point[] = ground.map((p) => [...p, 0]);
  const tops = new Map([...day.mainStop.keys()].map((gate): [string, Point] => [gate, [...placeOf(gate), Math.max(...heights.map((h) => h.get(gate) ?? 0)) * metresPerPerson]]));
  points.push(...tops.values());
  return { points, tops, metresPerPerson, scale: Math.min(1.3, Math.max(0.35, (length / 3000) ** 0.75)) };
}

/** The most people at each station: from the hour of letting people off if there is one, otherwise from those waiting while buses run */
function tallest(day: Day, cityShare: number): Map<string, number> {
  const settings = { ...day.defaults, cityShare };
  if (day.chapters.some((c) => c.kind === "setdown")) return new Map(day.peak(settings).pillars.map((p) => [p.gate, p.people]));
  const { steps } = day.dispatch(settings).plan;
  return new Map([...day.mainStop.keys()].map((g) => [g, Math.max(0, ...steps.map((s) => s.backlog.get(g) ?? 0))]));
}
