/** 把这一刻的数字变成 deck.gl 图层。 */
import type { Layer } from "@deck.gl/core";
import { PathLayer, PointCloudLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { Network } from "../engine/network";
import type { Moment } from "../story/nov26";
import { type LngLat, offset, type Route, seeded, type Stretch } from "./geometry";
import { BREAK, CARRIED, dimmed, type Rgb, RIDING, VOID, WAITING } from "./palette";

/** 一个光点代表几人。路线上和人柱里都一样。 */
export const PEOPLE_PER_DOT = 2;
/** 人柱里一个人占几米高 */
export const METRES_PER_PERSON = 0.8;
const PILLAR_RADIUS = 135;
const DOTS_PER_FLOOR = 24;

type Point = [number, number, number];

interface Dots {
  id: string;
  points: Point[];
  color: Rgb;
  alpha: number;
  size: number;
  units: "meters" | "pixels";
}

export function sceneLayers(net: Network, routes: ReadonlyMap<string, Route>, stretches: ReadonlyMap<string, Stretch>, m: Moment): Layer[] {
  const broken = [...m.closed].map((key) => {
    const s = stretches.get(key)!;
    return s.route.path.slice(s.from, s.to);
  });
  const waiting: Point[] = [];
  const carried: Point[] = [];
  for (const p of m.pillars) {
    const s = net.stations.get(net.platformsAt(p.gate)[0]!)!;
    const dots = pillarDots([s.lon, s.lat], p.people);
    const cut = Math.round(p.waiting / PEOPLE_PER_DOT);
    waiting.push(...dots.slice(0, cut));
    carried.push(...dots.slice(cut));
  }
  return [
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
    line("break-edge", broken, BREAK, 22),
    line("break", broken, VOID, 17),
    new ScatterplotLayer({
      id: "stations",
      data: [...net.stations.values()],
      getPosition: (s) => [s.lon, s.lat],
      getRadius: 1.8,
      radiusUnits: "pixels",
      getFillColor: [112, 134, 160],
    }),
    cloud({ id: "riding", points: ridingDots(stretches, m.aboard), color: RIDING, alpha: 200, size: 1.3, units: "pixels" }),
    cloud({ id: "carried", points: carried, color: CARRIED, alpha: 190, size: 12.5, units: "meters" }),
    cloud({ id: "waiting", points: waiting, color: WAITING, alpha: 255, size: 17, units: "meters" }),
  ];
}

const line = (id: string, paths: LngLat[][], color: Rgb, width: number) =>
  new PathLayer<LngLat[]>({
    id,
    data: paths,
    getPath: (p) => p,
    getColor: color,
    getWidth: width,
    widthUnits: "pixels",
    capRounded: true,
    jointRounded: true,
  });

const cloud = ({ id, points, color, alpha, size, units }: Dots) =>
  new PointCloudLayer<Point>({
    id,
    data: points,
    getPosition: (p) => p,
    getColor: [...color, alpha],
    pointSize: size,
    sizeUnits: units,
    material: false,
  });

/** 从地面一层一层往上堆，所以高度就是人数 */
function pillarDots(centre: LngLat, people: number): Point[] {
  const floor = DOTS_PER_FLOOR * PEOPLE_PER_DOT * METRES_PER_PERSON;
  const random = seeded(1);
  return Array.from({ length: Math.round(people / PEOPLE_PER_DOT) }, (_, i) => {
    const turn = i * 2.39996; // 黄金角，点不会挤在一起
    const r = PILLAR_RADIUS * Math.sqrt(((i % DOTS_PER_FLOOR) + 0.5) / DOTS_PER_FLOOR);
    const [lng, lat] = offset(centre, r * Math.cos(turn), r * Math.sin(turn));
    return [lng, lat, (i / DOTS_PER_FLOOR + 0.5 * random()) * floor];
  });
}

function ridingDots(stretches: ReadonlyMap<string, Stretch>, aboard: ReadonlyMap<string, number>): Point[] {
  const random = seeded(26);
  const out: Point[] = [];
  for (const [key, people] of aboard) {
    const { route, from, to } = stretches.get(key)!;
    // 不够一个光点时按机会画，总数才不会偏
    const dots = Math.floor(people / PEOPLE_PER_DOT + random());
    for (let i = 0; i < dots; i++) {
      const p = route.path.at(from + (to - from) * random());
      out.push([...offset(p, (random() - 0.5) * 60, (random() - 0.5) * 60), 0]);
    }
  }
  return out;
}
