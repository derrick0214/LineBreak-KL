/** Turns one moment of the timeline into deck.gl layers. */
import type { Layer } from "@deck.gl/core";
import { PathLayer, PointCloudLayer, ScatterplotLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { type Network, trackKey } from "../engine/network";
import type { Plan } from "../engine/plan";
import type { Day, Peak } from "../story/incident";
import { runTimes } from "../story/moment";
import type { Status } from "../story/notices";
import { clamp01, type Frame, pillarAt, SETTLE, stepAt, waitingAt, wholeWaiting } from "../story/timeline";
import type { Block } from "./block";
import { busBody, busesOn, type BusSpot } from "./buses";
import type { Camera } from "./camera";
import { buildCity, type Lights } from "./city";
import { columns, type Pile, type Ripple, ripples } from "./columns";
import { Flow } from "./flow";
import { type LngLat, type Route, type Stretch, trackStretches } from "./geometry";
import { lrt, type Train } from "./lrt";
import { dimmed, NIGHT, type Rgb, type Tone, vivid } from "./palette";
import { PEOPLE_PER_DOT, Stack } from "./pillars";
import type { Stage } from "./stage";
import { type Run, runAlong, shuttleRuns, shuttleTrains, turningTrains } from "./trains";

/** Labels on the picture that follow the camera */
export interface Anchor {
  key: string;
  at: LngLat;
  metres: number;
}

/** The number beside a column. If people is null, only those still waiting count. */
export interface PillarText {
  people: number | null;
  waiting: number;
}

export interface Picture {
  layers: Layer[];
  /** Only before anything is cut: what stands among the buildings and can be behind them */
  among: (now: number, camera: Camera, lights: Lights | null, light: boolean) => Layer[];
  anchors: Anchor[];
  pillars: Map<string, PillarText>;
}

/** What changes with the panel, and how far the notices have got */
export interface Live {
  peak: Peak;
  plan: Plan;
  busCycleMin: number;
  /** Minutes between shuttle trains. null = none */
  trainEveryMin: number | null;
  status: Status | null;
  /** The segment pointed at while choosing */
  preview: string | null;
}


/** Minutes for the ripple of an arriving train to fade */
const RIPPLE_MIN = 3.6;

export function buildScene(net: Network, routes: ReadonlyMap<string, Route>, day: Day, stage: Stage, tone: Tone = NIGHT): (f: Frame, live: Live) => Picture {
  const { story, shuttle } = day;
  const { scale, metresPerPerson } = stage;
  const radius = 118 * scale;
  /** With many people each one gets less height, so the dots must be smaller to still read as single people */
  const grain = 9.5 * scale * Math.min(1, Math.max(0.55, Math.sqrt(metresPerPerson / 0.7)));
  const stretches = trackStretches(net, routes);
  const stretchOf = (from: string, to: string) => {
    const key = trackKey(from, to);
    const s = stretches.get(key)!;
    const minutes = net.trackMinutes.get(key)!;
    return net.tracks.get(key)![0] === from ? { ...s, minutes } : { route: s.route, from: s.to, to: s.from, minutes };
  };
  // People switching lines are drawn separately in blue, so take them off the trains first or they would appear twice
  const others = new Map([...day.aboard].map(([way, n]) => [way, Math.max(0, n - (day.rerouted.get(way) ?? 0))]));
  const flow = (m: ReadonlyMap<string, number>) => new Flow(m, PEOPLE_PER_DOT, stretchOf);
  // Draw the affected line apart from the others, so the others can fade back after the dive
  const split = (m: ReadonlyMap<string, number>) => {
    const own = (way: string) => day.lines.includes(net.stations.get(way.split(">")[0]!)!.line);
    return { own: flow(new Map([...m].filter(([way]) => own(way)))), far: flow(new Map([...m].filter(([way]) => !own(way)))) };
  };
  const [usual, after, rerouted] = [split(day.usual), split(others), flow(day.rerouted)];
  const place = (platform: string): LngLat => {
    const s = net.stations.get(platform)!;
    return [s.lon, s.lat];
  };
  /** A gate's platform on a line, and how many metres along the route it is */
  const platformOn = (gate: string, line: string) => net.platformsAt(gate).find((p) => net.stations.get(p)!.line === line);
  const metresOn = (gate: string, line: string) => routes.get(line)!.path.locate(place(platformOn(gate, line)!));

  const stops = new Map(
    [...day.mainStop].map(([gate, { line, to }]) => {
      const at = place(net.platformsAt(gate)[0]!);
      const size = { metresPerPerson, radius, fall: 220 * scale };
      return [gate, { at, stack: new Stack(at, size), path: routes.get(line)!.path, from: metresOn(gate, line), to: metresOn(to, line) }];
    }),
  );
  const cuts = cutSections([...day.closed].map((k) => stretches.get(k)!));
  const sides = turningRuns(net, stretches, day);
  const shuttles = shuttle ? shuttleRuns(net, stretches, shuttle.gates, day.lines) : [];
  const trainLength = 660 * scale;
  const colorOf = new Map([...routes.values()].map((r) => [r.path, vivid(r.color)]));
  // Trains before the start run at the same interval, so the picture is not empty
  const first = day.headwayMin(story.startMin);
  const times = [...Array.from({ length: 40 }, (_, i) => -i * first), ...runTimes(story.startMin, day.headwayMin)];
  for (let i = 1; i < 500; i++) times.push(60 + i * first);
  /** The stations where trains really turn back */
  const turning = day.turnbacks.filter((g) => stops.has(g)).map((g) => stops.get(g)!.at);

  const city = day.service && buildCity(net, routes, day.service, day.usual, tone);

  const lines = (id: string, data: Route[], opacity: number, thin: number, plain = false) =>
    new PathLayer<Route>({
      id: `routes-${id}-${day.id}`,
      data,
      opacity,
      getPath: (r) => r.path.points as LngLat[],
      getColor: (r) => (plain ? tone.track : day.missingLines.includes(r.line) ? tone.unknown : dimmed(r.color, day.lines.includes(r.line) ? 0.6 : 0.42, tone)),
      getWidth: (r) => (day.lines.includes(r.line) ? 4.5 : 3),
      widthScale: thin,
      widthUnits: "pixels",
      capRounded: true,
      jointRounded: true,
    });
  const ownLines = [...routes.values()].filter((r) => day.lines.includes(r.line));
  const farLines = [...routes.values()].filter((r) => !day.lines.includes(r.line));
  const stations = (id: string, own: boolean, opacity: number) => new ScatterplotLayer({
    id: `stations-${id}`,
    data: [...net.stations.values()].filter((s) => day.lines.includes(s.line) === own),
    opacity,
    getPosition: (s) => [s.lon, s.lat],
    getRadius: 1.8,
    radiusUnits: "pixels",
    getFillColor: tone.station,
  });
  const sectionOf = ([a, b]: readonly [string, string]): Stretch => {
    const route = routes.get(day.lines[0]!)!;
    const [x, y] = [route.path.locate(place(a)), route.path.locate(place(b))];
    return { route, from: Math.min(x, y), to: Math.max(x, y) };
  };

  return (f, { peak, plan, busCycleMin, trainEveryMin, status, preview }) => {
    let black = f.cut > 0 ? cuts.map((c) => grow(c, f.cut)) : [];
    let slow: LngLat[][] = [];
    let broken = f.broken;
    if (status && f.noticeMinute !== null) {
      const spread = clamp01((f.noticeMinute - status.since) / SETTLE);
      if (status.slow) slow = pieces(sectionOf(status.slow), 90 * scale, 70 * scale);
      if (status.split) {
        const s = sectionOf(status.split);
        // The statements disagree: draw it half cut and half running, and take no side
        black = status.claims ? pieces(s, 330 * scale, 330 * scale) : [grow(s, spread)];
        broken = status.claims ? 0.5 : spread;
      }
    }

    const piles: Pile[] = [];
    const carried: number[] = [];
    const waiting: number[] = [];
    const buses: BusSpot[] = [];
    const pillars = new Map<string, PillarText>();
    const whole = f.dispatch === 0 ? null : wholeWaiting(plan, f.busMinute);
    const [longest] = cuts;
    const anchors: Anchor[] = [
      { key: "city", at: place("KJ15"), metres: 0 },
      { key: "trx", at: place("KG20"), metres: 0 },
    ];
    if (longest) anchors.push({ key: "break", at: longest.route.path.at((longest.from + longest.to) / 2), metres: 0 });
    const pointed = preview === null ? undefined : stretches.get(preview);
    if (pointed) anchors.push({ key: "preview", at: pointed.route.path.at((pointed.from + pointed.to) / 2), metres: 0 });
    for (const p of peak.pillars) {
      const { at, stack, path, from, to } = stops.get(p.gate)!;
      let height: number;
      if (f.dispatch === 0) {
        const state = pillarAt(p, f.t, f.hourStart);
        pillars.set(p.gate, state);
        stack.addFalling(f.t, f.hourStart, p.landings, state.carried, carried, waiting);
        height = state.people;
        piles.push({ at, carried: state.carried * metresPerPerson, waiting: state.waiting * metresPerPerson });
      } else {
        height = waitingAt(plan, p.gate, f.busMinute);
        pillars.set(p.gate, { people: null, waiting: whole!.get(p.gate)! });
        stack.addWaiting(height, waiting);
        piles.push({ at, carried: 0, waiting: height * metresPerPerson });
        const count = stepAt(plan, f.busMinute).buses.get(p.gate)!;
        buses.push(...busesOn(path, from, to, count, f.busMinute + f.idle, busCycleMin, story.bearing, scale));
      }
      anchors.push({ key: p.gate, at, metres: height * metresPerPerson });
      anchors.push({ key: `${p.gate} base`, at, metres: 0 });
    }

    if (city) {
      const chosen = pointed ? [pointed.route.path.slice(pointed.from, pointed.to)] : [];
      return {
        layers: [strokes("pointed-halo", chosen, tone.mark, 20, 0.2 * (1 - f.far)), strokes("pointed", chosen, tone.mark, 7, 1 - f.far)],
        among: (now, camera, lights, light) => city(now, camera, lights, 1 - f.far, light),
        anchors,
        pillars,
      };
    }
    // The closer the camera, the more other lines fade, but brighter again when showing who can switch
    const back = f.fly;
    /** Lines have a fixed width and would cover all of KL during the flight in, so draw them only when close */
    const near = f.far > 0 ? clamp01((f.fly - 0.5) / 0.3) : 1;
    const layers: Layer[] = [
      lines("far", farLines, 1 - 0.55 * back, 1 - 0.7 * f.far),
      // Two of the lines are red themselves. Once cut, only the break may be red, so the rest of the line turns plain
      lines("own-plain", ownLines, Math.min(1, broken * 2), 1 - 0.7 * f.far, true),
      lines("own", ownLines, 1 - Math.min(1, broken * 2), 1 - 0.7 * f.far),
      strokes("slow", slow, tone.slow, 9, 0.85),
      strokes("break-edge", black, tone.break, 22, near, !status?.claims),
      strokes("break", black, tone.void, 17, near, !status?.claims),
      stations("far", false, (1 - 0.6 * back) * (1 - f.far)),
      stations("own", true, 1 - f.far),
    ];
    // Smaller dots from far away, so the line colours show
    const dot = 0.8 + 0.5 * f.fly;
    const startHour = Math.floor(story.startMin / 60);
    const hour = Math.floor((story.startMin + Math.max(0, f.busMinute - 1e-6)) / 60);
    const busy = f.dispatch > 0 ? Math.min(1, day.hourShare[hour % 24]! / day.hourShare[startHour]!) : 1;
    const dim = 1 - 0.55 * f.reroute;
    const ride = f.ride + f.idle;
    const riders = (id: string, { own, far }: typeof usual, many: number, shown: number) => {
      const away = far.at(ride, many);
      // Two colours fade over each other. The dots themselves do not change
      if (back > 0) layers.push(cloud(`riding-${id}-far`, away, tone.far, 0.3 * back * shown, dot, "pixels"));
      if (back < 1) layers.push(cloud(`riding-${id}-near`, away, tone.riding, 0.78 * (1 - back) * shown, dot, "pixels"));
      layers.push(cloud(`riding-${id}-own`, own.at(ride, many), tone.riding, 0.78 * shown, dot, "pixels"));
    };
    if (broken < 1) riders("usual", usual, 1, 1 - broken);
    if (broken > 0) riders("after", after, busy, broken * dim);
    if (broken > 0) layers.push(cloud("rerouted", rerouted.at(ride, busy), tone.rerouted, broken * (0.38 + 0.62 * f.reroute), 1.5 + f.reroute, "pixels"));
    const trains = (id: string, list: Train[], stripe: (t: Train) => Rgb, shown: number) =>
      layers.push(carriages(id, list.flatMap((t) => lrt(t, stripe(t), scale, tone)), shown));
    // Trains keep turning back at both ends while buses run
    const turns = Math.max(f.trains, f.dispatch);
    if (turns > 0) {
      const now = (f.dispatch > 0 ? f.busMinute : f.minute) + f.idle;
      const rings: Ripple[] = times.filter((t) => t <= now && now - t < RIPPLE_MIN).flatMap((t) => turning.map((at) => ({ at, age: (now - t) / RIPPLE_MIN })));
      layers.push(ripples(rings, radius * 1.2, turns, tone));
      trains("trains", sides.flatMap((run) => turningTrains(run, now, times, trainLength, radius)), (t) => colorOf.get(t.path)!, turns);
    }
    if (shuttle && trainEveryMin !== null && (f.trains > 0 || f.dispatch > 0)) {
      const now = (f.dispatch > 0 ? f.busMinute : f.minute) + f.idle;
      const moving = shuttles.flatMap((run) => shuttleTrains(run, now, trainEveryMin, trainLength));
      trains("shuttles", moving, () => tone.carried, Math.max(f.trains, f.dispatch));
    }
    const pile = f.dispatch > 0 ? 1 : f.replay * (1 - 0.6 * f.reroute);
    layers.push(
      carriages("buses", buses.flatMap((b) => busBody(b, scale, tone)), f.dispatch),
      ...columns(piles, radius, pile, tone),
      cloud("carried", Float32Array.from(carried), tone.carried, 0.42 * pile, 0.72 * grain, "meters"),
      cloud("waiting", Float32Array.from(waiting), tone.waiting, pile, grain, "meters"),
    );
    return { layers, among: () => [], anchors, pillars };
  };
}

/** Split the break by line, one piece per line, the longest first */
function cutSections(parts: readonly Stretch[]): Stretch[] {
  const byRoute = new Map<Route, number[]>();
  for (const { route, from, to } of parts) byRoute.set(route, [...(byRoute.get(route) ?? []), from, to]);
  return [...byRoute]
    .map(([route, ends]) => ({ route, from: Math.min(...ends), to: Math.max(...ends) }))
    .sort((a, b) => b.to - b.from - (a.to - a.from));
}

/** Grows from the middle outwards */
function grow({ route, from, to }: Stretch, done: number): LngLat[] {
  const middle = (from + to) / 2;
  const half = Math.max(1, (done * (to - from)) / 2);
  return route.path.slice(middle - half, middle + half);
}

/** Piece by piece: draw on metres, skip off metres */
function pieces({ route, from, to }: Stretch, on: number, off: number): LngLat[][] {
  const count = Math.max(1, Math.round((to - from + off) / (on + off)));
  const unit = (to - from + off) / count;
  return Array.from({ length: count }, (_, i) => route.path.slice(from + i * unit, from + i * unit + unit - off));
}

/** Trains that turn back: from the turn-back station outwards, away from the break */
function turningRuns(net: Network, stretches: ReadonlyMap<string, Stretch>, day: Day): Run[] {
  const runs: Run[] = [];
  const seen = new Set<string>();
  for (const line of new Set([...day.closed].flatMap((k) => net.tracks.get(k)!.map((p) => net.stations.get(p)!.line)))) {
    const ids = [...net.stations.values()].filter((s) => s.line === line).map((s) => s.id);
    const cut = [...day.closed].flatMap((k) => net.tracks.get(k)!).map((p) => ids.indexOf(p)).filter((i) => i >= 0);
    for (const gate of day.turnbacks) {
      const i = ids.findIndex((id) => net.gateOf(id) === gate);
      if (i < 0 || seen.has(gate)) continue; // Draw a station shared by two lines only once
      const away = i <= Math.min(...cut) ? ids.slice(0, i + 1).reverse() : i >= Math.max(...cut) ? ids.slice(i) : [];
      if (away.length < 2) continue;
      seen.add(gate);
      runs.push(runAlong(net, stretches, away));
    }
  }
  return runs;
}

const strokes = (id: string, paths: LngLat[][], color: Rgb, width: number, opacity = 1, round = true) =>
  new PathLayer<LngLat[]>({
    id,
    data: paths,
    getPath: (p) => p,
    getColor: color,
    getWidth: width,
    widthUnits: "pixels",
    capRounded: round,
    jointRounded: true,
    opacity,
    parameters: { depthCompare: "always", depthWriteEnabled: false }, // All flat on the ground and drawn in order, so the red edge does not flicker against the black
  });

const carriages = (id: string, data: Block[], opacity: number) =>
  new SolidPolygonLayer<Block>({
    id,
    data,
    getPolygon: (b) => b.outline,
    getElevation: (b) => b.height,
    getFillColor: (b) => b.color,
    extruded: true,
    visible: data.length > 0, // Drawing it while empty makes the graphics card report an error
    opacity,
    material: { ambient: 0.72, diffuse: 0.5, shininess: 8, specularColor: [30, 34, 40] },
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
