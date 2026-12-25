/** Measuring distance along a route, cutting out a piece, placing dots. */
import type { Network } from "../engine/network";

export type LngLat = [number, number];

const METRES_PER_DEGREE = 111_320;

export function metresBetween(a: LngLat, b: LngLat): number {
  const x = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(x, b[1] - a[1]) * METRES_PER_DEGREE;
}

export function offset([lng, lat]: LngLat, east: number, north: number): LngLat {
  return [lng + east / (METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180)), lat + north / METRES_PER_DEGREE];
}

export class RoutePath {
  readonly length: number;
  /** Metres from the start for every point */
  private readonly along: number[] = [0];

  constructor(readonly points: readonly LngLat[]) {
    if (points.length < 2) throw new Error("A route needs at least two points");
    for (let i = 1; i < points.length; i++) this.along.push(this.along[i - 1]! + metresBetween(points[i - 1]!, points[i]!));
    this.length = this.along.at(-1)!;
  }

  at(metres: number): LngLat {
    const m = Math.min(this.length, Math.max(0, metres));
    let low = 0;
    let high = this.points.length - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (this.along[mid]! <= m) low = mid;
      else high = mid;
    }
    const [a, b] = [this.points[low]!, this.points[high]!];
    const gap = this.along[high]! - this.along[low]!;
    const f = gap > 0 ? (m - this.along[low]!) / gap : 0;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }

  /** The closest place on the route to this point, in metres from the start */
  locate(p: LngLat): number {
    const squash = Math.cos((p[1] * Math.PI) / 180);
    let best = Infinity;
    let found = 0;
    for (let i = 1; i < this.points.length; i++) {
      const [a, b] = [this.points[i - 1]!, this.points[i]!];
      const [dx, dy] = [(b[0] - a[0]) * squash, b[1] - a[1]];
      const [px, py] = [(p[0] - a[0]) * squash, p[1] - a[1]];
      const size = dx * dx + dy * dy;
      const f = size > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / size)) : 0;
      const d = (px - f * dx) ** 2 + (py - f * dy) ** 2;
      if (d < best) {
        best = d;
        found = this.along[i - 1]! + f * (this.along[i]! - this.along[i - 1]!);
      }
    }
    return found;
  }

  slice(from: number, to: number): LngLat[] {
    const [a, b] = from <= to ? [from, to] : [to, from];
    const inside = this.points.filter((_, i) => this.along[i]! > a && this.along[i]! < b);
    return [this.at(a), ...inside, this.at(b)];
  }
}

export interface Route {
  line: string;
  /** For example Kelana Jaya */
  name: string;
  color: string;
  path: RoutePath;
}

interface LinesFile {
  features: { properties: { line: string; name: string; color: string }; geometry: { coordinates: LngLat[] } }[];
}

export function parseRoutes(geojson: string): Map<string, Route> {
  const { features } = JSON.parse(geojson) as LinesFile;
  return new Map(
    features.map(({ properties: { line, name, color }, geometry }) => [
      line,
      { line, name: name.replace(/^KL /, "").replace(/ Line$/, ""), color, path: new RoutePath(geometry.coordinates) },
    ]),
  );
}

/** Where a track starts and ends on its route */
export interface Stretch {
  route: Route;
  from: number;
  to: number;
}

export function trackStretches(net: Network, routes: ReadonlyMap<string, Route>): Map<string, Stretch> {
  const place = new Map<string, number>();
  for (const s of net.stations.values()) {
    const route = routes.get(s.line);
    if (!route) throw new Error(`The route map has no line ${s.line}`);
    place.set(s.id, route.path.locate([s.lon, s.lat]));
  }
  return new Map(
    [...net.tracks].map(([key, [a, b]]) => [
      key,
      { route: routes.get(net.stations.get(a)!.line)!, from: place.get(a)!, to: place.get(b)! },
    ]),
  );
}

/** Random numbers with a fixed seed, so every replay is the same */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
