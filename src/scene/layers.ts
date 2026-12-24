/** 把时间轴上的一刻变成 deck.gl 图层。 */
import type { Layer } from "@deck.gl/core";
import { PathLayer, PointCloudLayer, ScatterplotLayer } from "@deck.gl/layers";
import { type Network, trackKey } from "../engine/network";
import type { Moment } from "../story/nov26";
import { type Frame, pillarAt, type PillarState } from "../story/timeline";
import { Flow } from "./flow";
import { type LngLat, type Route, type Stretch, trackStretches } from "./geometry";
import { BREAK, CARRIED, dimmed, type Rgb, RIDING, TRAIN, VOID, WAITING } from "./palette";
import { METRES_PER_PERSON, PEOPLE_PER_DOT, PillarDots } from "./pillars";
import { runAlong, shuttleTrains, turningTrains } from "./trains";

/** 贴在画面上的字，位置跟着镜头走 */
export interface Anchor {
  key: string;
  at: LngLat;
  metres: number;
}

export interface Picture {
  layers: Layer[];
  anchors: Anchor[];
  pillars: Map<string, PillarState>;
}

export function buildScene(net: Network, routes: ReadonlyMap<string, Route>, m: Moment): (f: Frame) => Picture {
  const stretches = trackStretches(net, routes);
  const stretchOf = (from: string, to: string) => {
    const key = trackKey(from, to);
    const s = stretches.get(key)!;
    const minutes = net.trackMinutes.get(key)!;
    return net.tracks.get(key)![0] === from ? { ...s, minutes } : { route: s.route, from: s.to, to: s.from, minutes };
  };
  const usual = new Flow(m.usual, PEOPLE_PER_DOT, stretchOf);
  const after = new Flow(m.aboard, PEOPLE_PER_DOT, stretchOf);
  const place = (platform: string): LngLat => {
    const s = net.stations.get(platform)!;
    return [s.lon, s.lat];
  };
  const pillars = m.pillars.map((p) => {
    const at = place(net.platformsAt(p.gate)[0]!);
    return { p, at, dots: new PillarDots(at, p.people, m.headwayMin) };
  });

  // 断口在同一条线上：找出两端，断口从中间往两边变黑
  const cut = cutSection([...m.closed].map((k) => stretches.get(k)!));
  const line = [...net.stations.values()].filter((s) => s.line === cut.route.line).map((s) => s.id);
  const gap = line.filter((id) => m.pillars.some((p) => p.gate === net.gateOf(id)));
  const [first, last] = [line.indexOf(gap[0]!), line.indexOf(gap.at(-1)!)];
  const sides = [line.slice(0, first + 1).reverse(), line.slice(last)].map((ids) => runAlong(net, stretches, ids));
  const shuttles = [gap, [...gap].reverse()].map((ids) => runAlong(net, stretches, ids));

  const base = [
    new PathLayer<Route>({
      id: "routes",
      data: [...routes.values()],
      getPath: (r) => r.path.points as LngLat[],
      getColor: (r) => dimmed(r.color, 0.5),
      getWidth: 3.5,
      widthUnits: "pixels",
      capRounded: true,
      jointRounded: true,
    }),
  ];
  const stations = new ScatterplotLayer({
    id: "stations",
    data: [...net.stations.values()],
    getPosition: (s) => [s.lon, s.lat],
    getRadius: 1.8,
    radiusUnits: "pixels",
    getFillColor: [112, 134, 160],
  });

  return (f) => {
    const half = (f.cut * (cut.to - cut.from)) / 2;
    const middle = (cut.from + cut.to) / 2;
    const broken = half > 0 ? [cut.route.path.slice(middle - half, middle + half)] : [];
    const carried: number[] = [];
    const waiting: number[] = [];
    const states = new Map<string, PillarState>();
    const anchors: Anchor[] = [
      { key: "city", at: place("KJ15"), metres: 0 },
      { key: "break", at: cut.route.path.at(middle), metres: 0 },
    ];
    for (const { p, at, dots } of pillars) {
      const state = pillarAt(p, f.t, m.headwayMin, m.trainEveryMin);
      states.set(p.gate, state);
      dots.add(f.t, state.carried, carried, waiting);
      anchors.push({ key: p.gate, at, metres: state.people * METRES_PER_PERSON });
    }
    const layers: Layer[] = [
      ...base,
      strokes("break-edge", broken, BREAK, 22),
      strokes("break", broken, VOID, 17),
      stations,
    ];
    // 远看时光点小一点，路线的颜色才看得出来
    const dot = 0.8 + 0.5 * f.fly;
    if (f.broken < 1) layers.push(cloud("riding-usual", usual.at(f.ride), RIDING, 0.78 * (1 - f.broken), dot, "pixels"));
    if (f.broken > 0) layers.push(cloud("riding-after", after.at(f.ride), RIDING, 0.78 * f.broken, dot, "pixels"));
    if (f.trains > 0) {
      const turning = sides.flatMap((run) => turningTrains(run, f.minute, m.headwayMin));
      const shuttle = shuttles.flatMap((run) => shuttleTrains(run, f.minute, m.trainEveryMin));
      layers.push(strokes("trains", turning, TRAIN, 6, f.trains), strokes("shuttles", shuttle, CARRIED, 8, f.trains));
    }
    layers.push(
      cloud("carried", Float32Array.from(carried), CARRIED, 0.75, 12.5, "meters"),
      cloud("waiting", Float32Array.from(waiting), WAITING, 1, 17, "meters"),
    );
    return { layers, anchors, pillars: states };
  };
}

function cutSection(parts: readonly Stretch[]): Stretch {
  const route = parts[0]?.route;
  if (!route || parts.some((s) => s.route !== route)) throw new Error("断口要在同一条线上");
  const ends = parts.flatMap((s) => [s.from, s.to]);
  return { route, from: Math.min(...ends), to: Math.max(...ends) };
}

const strokes = (id: string, paths: LngLat[][], color: Rgb, width: number, opacity = 1) =>
  new PathLayer<LngLat[]>({
    id,
    data: paths,
    getPath: (p) => p,
    getColor: color,
    getWidth: width,
    widthUnits: "pixels",
    capRounded: true,
    jointRounded: true,
    opacity,
  });

const cloud = (id: string, xyz: Float32Array, color: Rgb, opacity: number, size: number, sizeUnits: "meters" | "pixels") =>
  new PointCloudLayer({
    id,
    data: { length: xyz.length / 3, attributes: { getPosition: { value: xyz, size: 3 } } },
    getColor: color,
    pointSize: size,
    sizeUnits,
    material: false,
    opacity,
  });
