/** 把时间轴上的一刻变成 deck.gl 图层。 */
import type { Layer } from "@deck.gl/core";
import { ColumnLayer, PathLayer, PointCloudLayer, ScatterplotLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { type Network, trackKey } from "../engine/network";
import type { Plan } from "../engine/plan";
import type { Day, Peak } from "../story/incident";
import { runTimes } from "../story/moment";
import type { Status } from "../story/notices";
import { clamp01, type Frame, pillarAt, SETTLE, stepAt, waitingAt } from "../story/timeline";
import { busesOn, type BusSpot } from "./buses";
import { columns, type Pile, type Ripple, ripples } from "./columns";
import { Flow } from "./flow";
import { type LngLat, type Route, type Stretch, trackStretches } from "./geometry";
import { type Block, lrt, type Train } from "./lrt";
import { BREAK, BUS, CARRIED, dimmed, FAR, REROUTED, type Rgb, RIDING, SLOW, TRAIN, UNKNOWN, vivid, VOID, WAITING } from "./palette";
import { PEOPLE_PER_DOT, Stack } from "./pillars";
import type { Stage } from "./stage";
import { type Run, runAlong, shuttleTrains, turningTrains } from "./trains";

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

/** 面板改了之后会变的东西，和公告说到哪里 */
export interface Live {
  peak: Peak;
  plan: Plan;
  busCycleMin: number;
  /** 接驳列车几分钟一班；null = 没有 */
  trainEveryMin: number | null;
  status: Status | null;
  /** 点选时指着的那一段 */
  preview: string | null;
}


/** 列车到站后，涟漪几分钟散完 */
const RIPPLE_MIN = 3.6;

export function buildScene(net: Network, routes: ReadonlyMap<string, Route>, day: Day, stage: Stage): (f: Frame, live: Live) => Picture {
  const { story, shuttle } = day;
  const { scale, metresPerPerson } = stage;
  const radius = 118 * scale;
  /** 人很多时，一个人占的高度小，点也要小，才看得出是一个个人 */
  const grain = 9.5 * scale * Math.min(1, Math.max(0.55, Math.sqrt(metresPerPerson / 0.7)));
  const stretches = trackStretches(net, routes);
  const stretchOf = (from: string, to: string) => {
    const key = trackKey(from, to);
    const s = stretches.get(key)!;
    const minutes = net.trackMinutes.get(key)!;
    return net.tracks.get(key)![0] === from ? { ...s, minutes } : { route: s.route, from: s.to, to: s.from, minutes };
  };
  // 改搭其他线的人另外用蓝色画，所以先从车上的人里拿掉，才不会画两次
  const others = new Map([...day.aboard].map(([way, n]) => [way, Math.max(0, n - (day.rerouted.get(way) ?? 0))]));
  const flow = (m: ReadonlyMap<string, number>) => new Flow(m, PEOPLE_PER_DOT, stretchOf);
  // 出事的线和其他线分开画，俯冲之后其他线才能退到背景里
  const split = (m: ReadonlyMap<string, number>) => {
    const own = (way: string) => day.lines.includes(net.stations.get(way.split(">")[0]!)!.line);
    return { own: flow(new Map([...m].filter(([way]) => own(way)))), far: flow(new Map([...m].filter(([way]) => !own(way)))) };
  };
  const [usual, after, rerouted] = [split(day.usual), split(others), flow(day.rerouted)];
  const place = (platform: string): LngLat => {
    const s = net.stations.get(platform)!;
    return [s.lon, s.lat];
  };
  /** 某个闸口在某条线上的月台，和它在路线上第几米 */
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
  const shuttles = shuttle ? shuttleRuns(net, stretches, shuttle.gates) : [];
  const trainLength = 660 * scale;
  const colorOf = new Map([...routes.values()].map((r) => [r.path, vivid(r.color)]));
  // 开始前的列车也照一样的间隔，画面才不会空
  const first = day.headwayMin(story.startMin);
  const times = [...Array.from({ length: 40 }, (_, i) => -i * first), ...runTimes(story.startMin, day.headwayMin)];
  for (let i = 1; i < 500; i++) times.push(60 + i * first);
  /** 列车真的在哪些站掉头 */
  const turning = day.turnbacks.filter((g) => stops.has(g)).map((g) => stops.get(g)!.at);

  const picking = day.closed.size === 0;

  const lines = (id: string, data: Route[], opacity: number, thin: number) =>
    new PathLayer<Route>({
      id: `routes-${id}-${day.id}`,
      data,
      opacity,
      getPath: (r) => r.path.points as LngLat[],
      getColor: (r) => (day.missingLines.includes(r.line) ? UNKNOWN : dimmed(r.color, day.lines.includes(r.line) || picking ? 0.6 : 0.42)),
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
    getFillColor: [112, 134, 160],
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
        // 说法互相矛盾：画成一截断、一截通，不选哪一边
        black = status.claims ? pieces(s, 330 * scale, 330 * scale) : [grow(s, spread)];
        broken = status.claims ? 0.5 : spread;
      }
    }

    const piles: Pile[] = [];
    const carried: number[] = [];
    const waiting: number[] = [];
    const buses: BusSpot[] = [];
    const pillars = new Map<string, PillarText>();
    const [longest] = cuts;
    const anchors: Anchor[] = [
      { key: "city", at: place("KJ15"), metres: 0 },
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
        pillars.set(p.gate, { people: null, waiting: height });
        stack.addWaiting(height, waiting);
        piles.push({ at, carried: 0, waiting: height * metresPerPerson });
        const count = stepAt(plan, f.busMinute).buses.get(p.gate)!;
        buses.push(...busesOn(path, from, to, count, f.busMinute + f.idle, busCycleMin, story.bearing, scale));
      }
      anchors.push({ key: p.gate, at, metres: height * metresPerPerson });
      anchors.push({ key: `${p.gate} base`, at, metres: 0 });
    }

    // 镜头越近，其他线退得越远；看谁能转线时再亮一点
    const back = picking ? 0 : f.fly;
    const layers: Layer[] = [
      lines("far", farLines, 1 - 0.55 * back, 1 - 0.7 * f.far),
      lines("own", ownLines, 1, 1 - 0.7 * f.far),
      strokes("slow", slow, SLOW, 9, 0.85),
      strokes("break-edge", black, BREAK, 22, 1, !status?.claims),
      strokes("break", black, VOID, 17, 1, !status?.claims),
      stations("far", false, (1 - 0.6 * back) * (1 - f.far)),
      stations("own", true, 1 - f.far),
    ];
    // 远看时光点小一点，路线的颜色才看得出来
    const dot = 0.8 + 0.5 * f.fly;
    const startHour = Math.floor(story.startMin / 60);
    const hour = Math.floor((story.startMin + Math.max(0, f.busMinute - 1e-6)) / 60);
    const busy = f.dispatch > 0 ? Math.min(1, day.hourShare[hour % 24]! / day.hourShare[startHour]!) : 1;
    const dim = 1 - 0.55 * f.reroute;
    const ride = f.ride + f.idle;
    const riders = (id: string, { own, far }: typeof usual, many: number, shown: number) => {
      const away = far.at(ride, many);
      // 两种颜色叠着淡入淡出，光点本身没有变
      if (back > 0) layers.push(cloud(`riding-${id}-far`, away, FAR, 0.3 * back * shown, dot, "pixels"));
      if (back < 1) layers.push(cloud(`riding-${id}-near`, away, RIDING, 0.78 * (1 - back) * shown, dot, "pixels"));
      layers.push(cloud(`riding-${id}-own`, own.at(ride, many), RIDING, 0.78 * shown, dot, "pixels"));
    };
    if (broken < 1) riders("usual", usual, 1, 1 - broken);
    if (broken > 0) riders("after", after, busy, broken * dim);
    if (broken > 0) layers.push(cloud("rerouted", rerouted.at(ride, busy), REROUTED, broken * (0.38 + 0.62 * f.reroute), 1.5 + f.reroute, "pixels"));
    const trains = (id: string, list: Train[], stripe: (t: Train) => Rgb, shown: number) =>
      layers.push(carriages(id, list.flatMap((t) => lrt(t, stripe(t), scale)), shown));
    // 派巴士的时候，列车还是一直在两端掉头
    const turns = Math.max(f.trains, f.dispatch);
    if (turns > 0) {
      const now = (f.dispatch > 0 ? f.busMinute : f.minute) + f.idle;
      const rings: Ripple[] = times.filter((t) => t <= now && now - t < RIPPLE_MIN).flatMap((t) => turning.map((at) => ({ at, age: (now - t) / RIPPLE_MIN })));
      layers.push(ripples(rings, radius * 1.2, turns));
      trains("trains", sides.flatMap((run) => turningTrains(run, now, times, trainLength, radius)), (t) => colorOf.get(t.path)!, turns);
    }
    if (shuttle && trainEveryMin !== null && (f.trains > 0 || f.dispatch > 0)) {
      const now = (f.dispatch > 0 ? f.busMinute : f.minute) + f.idle;
      const moving = shuttles.flatMap((run) => shuttleTrains(run, now, trainEveryMin, trainLength));
      trains("shuttles", moving, () => CARRIED, Math.max(f.trains, f.dispatch));
    }
    const pile = f.dispatch > 0 ? 1 : f.replay * (1 - 0.6 * f.reroute);
    layers.push(
      blocks(buses, f.dispatch, scale), // 没有巴士时也放着，第一次出现才不会卡
      ...columns(piles, radius, pile),
      cloud("carried", Float32Array.from(carried), CARRIED, 0.42 * pile, 0.72 * grain, "meters"),
      cloud("waiting", Float32Array.from(waiting), WAITING, pile, grain, "meters"),
    );
    if (picking) {
      layers.push(strokes("pointed", pointed ? [pointed.route.path.slice(pointed.from, pointed.to)] : [], TRAIN, 9));
    }
    return { layers, anchors, pillars };
  };
}

/** 断口按线分开，每条线一段，长的在前 */
function cutSections(parts: readonly Stretch[]): Stretch[] {
  const byRoute = new Map<Route, number[]>();
  for (const { route, from, to } of parts) byRoute.set(route, [...(byRoute.get(route) ?? []), from, to]);
  return [...byRoute]
    .map(([route, ends]) => ({ route, from: Math.min(...ends), to: Math.max(...ends) }))
    .sort((a, b) => b.to - b.from - (a.to - a.from));
}

/** 从中间往两边长 */
function grow({ route, from, to }: Stretch, done: number): LngLat[] {
  const middle = (from + to) / 2;
  const half = Math.max(1, (done * (to - from)) / 2);
  return route.path.slice(middle - half, middle + half);
}

/** 一截一截：画 on 米，空 off 米 */
function pieces({ route, from, to }: Stretch, on: number, off: number): LngLat[][] {
  const count = Math.max(1, Math.round((to - from + off) / (on + off)));
  const unit = (to - from + off) / count;
  return Array.from({ length: count }, (_, i) => route.path.slice(from + i * unit, from + i * unit + unit - off));
}

/** 掉头的列车：从折返站往外，离开断口的方向 */
function turningRuns(net: Network, stretches: ReadonlyMap<string, Stretch>, day: Day): Run[] {
  const runs: Run[] = [];
  const seen = new Set<string>();
  for (const line of new Set([...day.closed].flatMap((k) => net.tracks.get(k)!.map((p) => net.stations.get(p)!.line)))) {
    const ids = [...net.stations.values()].filter((s) => s.line === line).map((s) => s.id);
    const cut = [...day.closed].flatMap((k) => net.tracks.get(k)!).map((p) => ids.indexOf(p)).filter((i) => i >= 0);
    for (const gate of day.turnbacks) {
      const i = ids.findIndex((id) => net.gateOf(id) === gate);
      if (i < 0 || seen.has(gate)) continue; // 两条线共用的站只画一次
      const away = i <= Math.min(...cut) ? ids.slice(0, i + 1).reverse() : i >= Math.max(...cut) ? ids.slice(i) : [];
      if (away.length < 2) continue;
      seen.add(gate);
      runs.push(runAlong(net, stretches, away));
    }
  }
  return runs;
}

/** 接驳列车：资料只写两端时，补上中间的站，来回各一条 */
function shuttleRuns(net: Network, stretches: ReadonlyMap<string, Stretch>, gates: readonly string[]): Run[] {
  const [start, end] = [net.platformsAt(gates[0]!)[0]!, net.platformsAt(gates.at(-1)!)[0]!];
  const ids = [...net.stations.values()].filter((s) => s.line === net.stations.get(start)!.line).map((s) => s.id);
  const between = ids.slice(ids.indexOf(start), ids.indexOf(end) + 1);
  return [between, [...between].reverse()].map((list) => runAlong(net, stretches, list));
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
    parameters: { depthCompare: "always", depthWriteEnabled: false }, // 都贴在地上，照先后画，红边才不会跟黑线打架
  });

const carriages = (id: string, data: Block[], opacity: number) =>
  new SolidPolygonLayer<Block>({
    id,
    data,
    getPolygon: (b) => b.outline,
    getElevation: (b) => b.height,
    getFillColor: (b) => b.color,
    extruded: true,
    visible: data.length > 0, // 空的时候照画，显卡会报错
    opacity,
    material: { ambient: 0.72, diffuse: 0.5, shininess: 8, specularColor: [30, 34, 40] },
  });

const blocks = (buses: BusSpot[], opacity: number, scale: number) =>
  new ColumnLayer<BusSpot>({
    id: "buses",
    data: buses,
    getPosition: (b) => b.at,
    getFillColor: (b) => (b.full ? BUS : [...BUS, 95]),
    material: { ambient: 0.85, diffuse: 0.35, shininess: 1, specularColor: [0, 0, 0] },
    diskResolution: 4,
    radius: 62 * scale,
    angle: 45,
    getElevation: 85 * scale,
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
