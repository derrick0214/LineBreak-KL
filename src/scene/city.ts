/**
 * The opening view: KL from above with every line running through it. Nothing is cut yet.
 * These layers share one depth buffer with the buildings, so trains pass behind towers. The tracks still shine through, because they are what this is about.
 */
import { COORDINATE_SYSTEM, type Layer } from "@deck.gl/core";
import { PathLayer, PointCloudLayer, ScatterplotLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { type Network, trackKey } from "../engine/network";
import type { Block } from "./block";
import type { Camera, Size } from "./camera";
import { Flow } from "./flow";
import { type LngLat, metresBetween, offset, type Route, RoutePath, trackStretches } from "./geometry";
import { lrt, type Train } from "./lrt";
import { inPage, PACKED } from "./pack";
import { lit, type Rgb, type Tone, vivid } from "./palette";
import { type Run, runAlong, runMinutes, shuttleTrains } from "./trains";

/** Looking at the city centre, on a screen 900 pixels tall */
const OVER_KL = { center: [101.7085, 3.1525] as LngLat, zoom: 14.35, pitch: 64, bearing: 30 };
export const overKl = ({ height }: Size): Camera => ({ ...OVER_KL, zoom: OVER_KL.zoom + Math.log2(height / 900) });

/** Metres the tracks stand above the street. Drawn the same everywhere, also where they really run underground */
const UP = 11;
/** People per dot. Fewer dots than in a replay, or they would hide the lines */
export const PEOPLE_PER_DOT_ABOVE = 20;
/** A train of size 1, in metres. A real four-car train on the Kelana Jaya line is 68.1 m long (railvolution.net, Innovia Metro 300) */
const DRAWN = 660;
const REAL = 68.1;
/** Trains are drawn larger than life, a little larger still when further away */
const sizeAt = (zoom: number) => Math.min(0.9, Math.max(0.3, 0.52 * 2 ** ((OVER_KL.zoom - zoom) / 2)));
/** How many times longer than real the trains are. Time runs faster by the same factor, so a train takes as long as a real one to cover its own length */
export const timesReal = (zoom: number) => (DRAWN * sizeAt(zoom)) / REAL;
/** Ampang and Sri Petaling run on the same tracks up to Chan Sow Lin. Draw them beside each other */
const SHARED = ["AG", "SP"] as const;

/** Lit windows, made by scripts/buildings.ts. Which lights are on is only for show */
const LIGHTS = { origin: [101.7085, 3.1525, 0] as [number, number, number], stride: 4 };
const GLOW: readonly Rgb[] = [[255, 214, 140], [255, 236, 196], [170, 205, 255]];
const GLASS: readonly Rgb[] = [[150, 178, 202], [132, 164, 192]];

export interface Lights {
  count: number;
  at: Float32Array;
  night: Uint8Array;
  day: Uint8Array;
}

/** If they cannot be loaded, the city simply has no lights */
export async function loadLights(): Promise<Lights | null> {
  try {
    let bytes: ArrayBuffer;
    if (PACKED) bytes = Uint8Array.from(atob(inPage("city-lights")), (c) => c.charCodeAt(0)).buffer;
    else {
      const response = await fetch(`${import.meta.env.BASE_URL}city/windows.bin`);
      if (!response.ok || response.headers.get("content-type")?.includes("html")) return null;
      bytes = await response.arrayBuffer();
    }
    const raw = new Int16Array(bytes);
    const count = Math.floor(raw.length / LIGHTS.stride);
    const lights = { count, at: new Float32Array(count * 3), night: new Uint8Array(count * 4), day: new Uint8Array(count * 4) };
    for (let i = 0; i < count; i++) {
      const [x, y, z, random] = raw.subarray(i * LIGHTS.stride, (i + 1) * LIGHTS.stride) as unknown as [number, number, number, number];
      lights.at.set([x / 4, y / 4, z], i * 3);
      const strength = 120 + ((random * 7) % 135);
      lights.night.set([...GLOW[random % GLOW.length]!, strength], i * 4);
      lights.day.set([...GLASS[random % GLASS.length]!, strength], i * 4);
    }
    return lights;
  } catch {
    return null;
  }
}

/** Two lines on one track, each moved to its own side where they run together. Finding out where takes a moment, moving them does not */
export function sideBySide(a: RoutePath, b: RoutePath): (metres: number) => [RoutePath, RoutePath] {
  const STEP = 60;
  const REACH = 5;
  const move = (path: RoutePath, other: RoutePath, way: 1 | -1) => {
    const spots = Array.from({ length: Math.ceil(path.length / STEP) + 1 }, (_, i) => path.at(i * STEP));
    const together = spots.map((p) => (metresBetween(other.at(other.locate(p)), p) < 20 ? 1 : 0));
    const moves = spots.map((p, i): LngLat => {
      // Part gradually, not with a jump
      const near = together.slice(Math.max(0, i - REACH), i + REACH + 1);
      const share = near.reduce<number>((n, x) => n + x, 0) / near.length;
      if (share === 0) return [0, 0];
      // Both use the direction of the first line, so they always end up on opposite sides
      const m = a.locate(p);
      const [from, to] = [a.at(m - STEP), a.at(m + STEP)];
      const [east, north] = [(to[0] - from[0]) * Math.cos((p[1] * Math.PI) / 180), to[1] - from[1]];
      const size = Math.hypot(east, north) || 1;
      return [(-north / size) * way * share, (east / size) * way * share];
    });
    return (metres: number) => new RoutePath(spots.map((p, i) => offset(p, moves[i]![0] * metres, moves[i]![1] * metres)));
  };
  const [left, right] = [move(a, b, 1), move(b, a, -1)];
  return (metres) => [left(metres), right(metres)];
}

interface Lane {
  path: LngLat[];
  color: Rgb;
}

const track = (id: string, data: Lane[], up: number, color: (l: Lane) => Rgb | [number, number, number, number], metres: number, pixels: number, opacity: number, hidden = false) =>
  new PathLayer<Lane>({
    id: `city-${id}`,
    data,
    getPath: (l) => l.path,
    modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, up, 1],
    getColor: color,
    getWidth: metres,
    widthUnits: "meters",
    widthMinPixels: pixels,
    widthMaxPixels: pixels * 4.5, // Up close the track must not be wider than the trains on it
    capRounded: true,
    jointRounded: true,
    opacity,
    // hidden: only where something stands in front
    parameters: hidden ? { depthCompare: "greater", depthWriteEnabled: false } : {},
  });

/** service: minutes between trains on each line. aboard: people on each track, "platform>platform" */
export function buildCity(net: Network, routes: ReadonlyMap<string, Route>, service: ReadonlyMap<string, number>, aboard: ReadonlyMap<string, number>, tone: Tone) {
  const night = tone.name === "night";
  /** The two shared lines need more room from far away, so keep one set per zoom step */
  const sets = new Map<number, { lanes: Lane[]; runs: { run: Run; every: number; color: Rgb }[]; riders: Flow }>();
  const [a, b] = SHARED.map((line) => routes.get(line)!);
  const beside = sideBySide(a!.path, b!.path);
  const setFor = (zoom: number) => {
    const apart = Math.round(Math.max(36, 2.6 * (78_200 / 2 ** (Math.round(zoom * 2) / 2))));
    let set = sets.get(apart);
    if (!set) {
      const [left, right] = beside(apart);
      const moved = new Map(routes).set(a!.line, { ...a!, path: left }).set(b!.line, { ...b!, path: right });
      const stretches = trackStretches(net, moved);
      const runs = [...moved.values()].flatMap((r) => {
        const ids = [...net.stations.values()].filter((s) => s.line === r.line).map((s) => s.id);
        return [ids, [...ids].reverse()].map((list) => ({ run: runAlong(net, stretches, list), every: service.get(r.line)!, color: vivid(r.color) }));
      });
      const riders = new Flow(aboard, PEOPLE_PER_DOT_ABOVE, (from, to) => {
        const key = trackKey(from, to);
        const s = stretches.get(key)!;
        const minutes = net.trackMinutes.get(key)!;
        return net.tracks.get(key)![0] === from ? { ...s, minutes } : { route: s.route, from: s.to, to: s.from, minutes };
      }, 16);
      sets.set(apart, (set = { riders, lanes: [...moved.values()].map((r) => ({ path: r.path.points as LngLat[], color: night ? lit(r.color, tone) : vivid(r.color) })), runs }));
    }
    return set;
  };
  const places = [...net.stations.values()].map((s): [number, number, number] => [s.lon, s.lat, UP + 2]);

  /** now: minutes that have passed on the tracks. shown: 0 to 1 while flying in. light: leave out what a slow computer cannot keep up with */
  return (now: number, { zoom, center }: Camera, lights: Lights | null, shown: number, light: boolean): Layer[] => {
    const { lanes, runs, riders } = setFor(zoom);
    const size = sizeAt(zoom);
    const close = Math.min(1, Math.max(0, (zoom - 12.2) / 0.6)) * shown;
    const thin = 0.35 + 0.65 * shown;
    const layers: Layer[] = night
      ? [
          track("glow-behind", lanes, UP, (l) => [...l.color, 45], 66, 9 * thin, close, true),
          track("line-behind", lanes, UP + 1, (l) => [...l.color, 190], 20, 3 * thin, 1, true),
          track("deck", lanes, UP, () => [70, 86, 110], 30, 4 * thin, 1),
          track("glow", lanes, UP, (l) => [...l.color, 62], 66, 9 * thin, close),
          track("line", lanes, UP + 1, (l) => l.color, 20, 3 * thin, 1),
        ]
      : [
          track("case-behind", lanes, UP, () => [255, 255, 255, 120], 36, 5.5 * thin, 1, true),
          track("line-behind", lanes, UP + 1, (l) => [...l.color, 175], 23, 3.4 * thin, 1, true),
          track("shade", lanes, UP, () => [32, 48, 72, 95], 52, 7.5 * thin, close),
          track("case", lanes, UP + 0.6, () => [255, 255, 255], 36, 5.5 * thin, 1),
          track("line", lanes, UP + 1.4, (l) => l.color, 23, 3.4 * thin, 1),
        ];
    layers.push(
      new ScatterplotLayer({ id: "city-stations", data: places, getPosition: (p) => p, getRadius: 15, radiusMinPixels: 1.6, radiusMaxPixels: 5, getFillColor: [255, 255, 255], getLineColor: night ? [30, 44, 66] : [60, 78, 104], stroked: true, lineWidthUnits: "pixels", getLineWidth: 1, opacity: shown }),
    );
    if (close > 0 && lights && !light) {
      const colour = night ? lights.night : lights.day;
      layers.push(
        new ScatterplotLayer({
          id: `city-windows-${tone.name}`,
          data: { length: lights.count, attributes: { getPosition: { value: lights.at, size: 3 }, getFillColor: { value: colour, size: 4 } } },
          coordinateSystem: COORDINATE_SYSTEM.METER_OFFSETS,
          coordinateOrigin: LIGHTS.origin,
          getRadius: 1.3,
          radiusMinPixels: 0.55,
          radiusMaxPixels: 2,
          billboard: true,
          opacity: close,
          parameters: { depthWriteEnabled: false },
        }),
      );
    }
    const people = riders.at(now, 1, UP + 3);
    layers.push(
      new PointCloudLayer({
        id: "city-riders",
        data: { length: people.length / 3, attributes: { getPosition: { value: people, size: 3 } } },
        getColor: tone.riding,
        pointSize: zoom < 11.5 ? 0.6 : 1.3,
        sizeUnits: "pixels",
        material: false,
        opacity: 0.8 * shown,
      }),
    );
    const trains: { train: Train; color: Rgb }[] = [];
    if (close > 0) {
      const reach = 8000 * 2 ** (OVER_KL.zoom - zoom);
      for (const { run, every, color } of runs) {
        const all = runMinutes(run);
        for (const train of shuttleTrains(run, now + all + every, every, DRAWN * size)) {
          const away = metresBetween(center, run.path.at(train.from + train.length / 2));
          if (away < reach) trains.push({ train: { ...train, away: light ? Infinity : away }, color });
        }
      }
    }
    const blocks = trains.flatMap(({ train, color }) => lrt(train, color, size, tone));
    layers.push(
      new SolidPolygonLayer<Block>({
        id: "city-trains",
        data: blocks,
        getPolygon: (b) => b.outline,
        modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, UP + 2, 1],
        getElevation: (b) => b.height,
        getFillColor: (b) => b.color,
        extruded: true,
        visible: blocks.length > 0,
        opacity: close,
        material: { ambient: 0.75, diffuse: 0.45, shininess: 20, specularColor: [90, 90, 90] },
      }),
    );
    return layers;
  };
}
