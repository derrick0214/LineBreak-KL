/** 把时间轴上的一刻变成 deck.gl 图层。 */
import type { Layer } from "@deck.gl/core";
import { ColumnLayer, PathLayer, PointCloudLayer, ScatterplotLayer } from "@deck.gl/layers";
import { type Network, trackKey } from "../engine/network";
import type { Plan } from "../engine/plan";
import { type Nov26, type Peak, START_HOUR } from "../story/nov26";
import { type Frame, pillarAt, stepAt, waitingAt } from "../story/timeline";
import { busesOn, type BusSpot } from "./buses";
import { Flow } from "./flow";
import { type LngLat, type Route, type Stretch, trackStretches } from "./geometry";
import { BREAK, BUS, CARRIED, dimmed, type Rgb, RIDING, TRAIN, VOID, WAITING } from "./palette";
import { METRES_PER_PERSON, PEOPLE_PER_DOT, Stack } from "./pillars";
import { runAlong, shuttleTrains, turningTrains } from "./trains";

/** 贴在画面上的字，位置跟着镜头走 */
export interface Anchor {
  key: string;
  at: LngLat;
  metres: number;
}

/** 人柱旁边的数字。people 是 null 时，只算还在等的人。 */
export interface PillarText {
  people: number | null;
  waiting: number;
}

export interface Picture {
  layers: Layer[];
  anchors: Anchor[];
  pillars: Map<string, PillarText>;
}

/** 面板改了之后会变的东西 */
export interface Live {
  peak: Peak;
  plan: Plan;
  busCycleMin: number;
}

export function buildScene(net: Network, routes: ReadonlyMap<string, Route>, day: Nov26): (f: Frame, live: Live) => Picture {
  const stretches = trackStretches(net, routes);
  const stretchOf = (from: string, to: string) => {
    const key = trackKey(from, to);
    const s = stretches.get(key)!;
    const minutes = net.trackMinutes.get(key)!;
    return net.tracks.get(key)![0] === from ? { ...s, minutes } : { route: s.route, from: s.to, to: s.from, minutes };
  };
  const usual = new Flow(day.usual, PEOPLE_PER_DOT, stretchOf);
  const after = new Flow(day.aboard, PEOPLE_PER_DOT, stretchOf);
  const place = (platform: string): LngLat => {
    const s = net.stations.get(platform)!;
    return [s.lon, s.lat];
  };

  // 断口在同一条线上：找出两端，断口从中间往两边变黑
  const cut = cutSection([...day.closed].map((k) => stretches.get(k)!));
  const { path } = cut.route;
  const line = [...net.stations.values()].filter((s) => s.line === cut.route.line).map((s) => s.id);
  const gap = line.filter((id) => day.mainStop.has(net.gateOf(id)));
  const [first, last] = [line.indexOf(gap[0]!), line.indexOf(gap.at(-1)!)];
  const sides = [line.slice(0, first + 1).reverse(), line.slice(last)].map((ids) => runAlong(net, stretches, ids));
  const shuttles = [gap, [...gap].reverse()].map((ids) => runAlong(net, stretches, ids));
  const stops = new Map(
    gap.map((id) => [net.gateOf(id), { at: place(id), metres: path.locate(place(id)), stack: new Stack(place(id)) }]),
  );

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

  return (f, { peak, plan, busCycleMin }) => {
    const half = (f.cut * (cut.to - cut.from)) / 2;
    const middle = (cut.from + cut.to) / 2;
    const broken = half > 0 ? [path.slice(middle - half, middle + half)] : [];
    const carried: number[] = [];
    const waiting: number[] = [];
    const buses: BusSpot[] = [];
    const pillars = new Map<string, PillarText>();
    const anchors: Anchor[] = [
      { key: "city", at: place("KJ15"), metres: 0 },
      { key: "break", at: path.at(middle), metres: 0 },
    ];
    for (const p of peak.pillars) {
      const { at, metres, stack } = stops.get(p.gate)!;
      let height: number;
      if (f.dispatch === 0) {
        const state = pillarAt(p, f.t, day.headwayMin, day.trainEveryMin);
        pillars.set(p.gate, state);
        stack.addFalling(f.t, p.people, state.carried, day.headwayMin, carried, waiting);
        height = state.people;
      } else {
        height = waitingAt(plan, p.gate, f.busMinute);
        pillars.set(p.gate, { people: null, waiting: height });
        stack.addWaiting(height, waiting);
        const count = stepAt(plan, f.busMinute).buses.get(p.gate)!;
        const to = stops.get(day.mainStop.get(p.gate)!)!.metres;
        buses.push(...busesOn(path, metres, to, count, f.busMinute, busCycleMin));
      }
      anchors.push({ key: p.gate, at, metres: height * METRES_PER_PERSON });
    }

    const layers: Layer[] = [
      ...base,
      strokes("break-edge", broken, BREAK, 22),
      strokes("break", broken, VOID, 17),
      stations,
    ];
    // 远看时光点小一点，路线的颜色才看得出来
    const dot = 0.8 + 0.5 * f.fly;
    const hour = START_HOUR + Math.floor(f.busMinute / 60 - 1e-6);
    const busy = f.dispatch > 0 ? Math.min(1, day.hourShare[Math.max(START_HOUR, hour)]! / day.hourShare[START_HOUR]!) : 1;
    if (f.broken < 1) layers.push(cloud("riding-usual", usual.at(f.ride, 1), RIDING, 0.78 * (1 - f.broken), dot, "pixels"));
    if (f.broken > 0) layers.push(cloud("riding-after", after.at(f.ride, busy), RIDING, 0.78 * f.broken, dot, "pixels"));
    if (f.trains > 0) {
      const turning = sides.flatMap((run) => turningTrains(run, f.minute, day.headwayMin));
      const shuttle = shuttles.flatMap((run) => shuttleTrains(run, f.minute, day.trainEveryMin));
      layers.push(strokes("trains", turning, TRAIN, 6, f.trains), strokes("shuttles", shuttle, CARRIED, 8, f.trains));
    }
    if (f.dispatch > 0) {
      const shuttle = shuttles.flatMap((run) => shuttleTrains(run, f.busMinute, day.trainEveryMin));
      layers.push(strokes("shuttles", shuttle, CARRIED, 8, f.dispatch));
    }
    layers.push(
      blocks(buses, f.dispatch), // 没有巴士时也放着，第一次出现才不会卡
      cloud("carried", Float32Array.from(carried), CARRIED, 0.75 * f.replay, 12.5, "meters"),
      cloud("waiting", Float32Array.from(waiting), WAITING, f.dispatch > 0 ? 1 : f.replay, 17, "meters"),
    );
    return { layers, anchors, pillars };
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

const blocks = (buses: BusSpot[], opacity: number) =>
  new ColumnLayer<BusSpot>({
    id: "buses",
    data: buses,
    getPosition: (b) => b.at,
    getFillColor: (b) => (b.full ? BUS : [...BUS, 95]),
    material: { ambient: 0.85, diffuse: 0.35, shininess: 1, specularColor: [0, 0, 0] },
    diskResolution: 4,
    radius: 62,
    angle: 45,
    getElevation: 85,
    extruded: true,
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
