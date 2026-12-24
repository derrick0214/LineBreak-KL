/** 自己点断的一段：镜头和文字都从那段轨道算出来。 */
import { type Kind, type Network, type Pair, trackKey } from "../engine/network";
import { nameOf } from "./moment";
import type { Story } from "./stories";

const METRES_PER_DEGREE = 111_320;
/** 镜头看着的方向，最好背后是市中心 */
const CITY_GATE = "KJ13";
/** 11 月 26 日的镜头：断口 3 公里、人柱最高约 2.2 公里时刚好 */
const MODEL = { zoom: 13.55, metres: 3050, tallest: 1500 };

const SLUG = "pick";

const BASE: Story = {
  slug: SLUG,
  date: "自己点断",
  usual: { title: "点断任何一段", when: "平常工作日早上 8 点多" },
  chapters: [{ kind: "usual", title: "点断任何一段" }],
  startMin: 8 * 60,
  durationMin: 120,
  broken: { title: "", lines: ["", ""] },
  ifSent: "如果 8 点就派出",
  warnings: [],
  camera: { center: [101.643, 3.083], zoom: 11.62, pitch: 50, bearing: 52 },
  phoneShift: [0, 0],
  panelShift: [0.016, -0.0205],
  metresPerPerson: 0.8,
};

/** 还没点断：看整个 KL */
export const PICKING: Story = BASE;

export function storyForCut(net: Network, [a, b]: Pair, totals: Record<Kind, number>, warnings: readonly string[], tallest: number): Story {
  const [from, to] = [net.stations.get(a)!, net.stations.get(b)!];
  const middle: [number, number] = [(from.lon + to.lon) / 2, (from.lat + to.lat) / 2];
  const east = (to.lon - from.lon) * METRES_PER_DEGREE;
  const north = (to.lat - from.lat) * METRES_PER_DEGREE;
  const metres = Math.hypot(east, north);
  const zoom = Math.min(15, Math.max(12.4, MODEL.zoom + Math.log2(MODEL.metres / metres)));
  const scale = 2 ** (MODEL.zoom - zoom);

  // 断口横着放，再选背后比较靠近市中心的那一边
  const city = net.stations.get(net.platformsAt(CITY_GATE)[0]!)!;
  const degrees = (x: number, y: number) => (Math.atan2(x, y) * 180) / Math.PI;
  const toCity = degrees(city.lon - middle[0], city.lat - middle[1]);
  const across = degrees(east, north) + 90;
  const bearing = (Math.cos(((across - toCity) * Math.PI) / 180) >= 0 ? across : across + 180 + 360) % 360;
  /** 往镜头方向走 ahead 米、往画面右边走 right 米 */
  const move = (ahead: number, right: number): [number, number] => {
    const r = (bearing * Math.PI) / 180;
    return [(ahead * Math.sin(r) + right * Math.cos(r)) / METRES_PER_DEGREE, (ahead * Math.cos(r) - right * Math.sin(r)) / METRES_PER_DEGREE];
  };
  const [x, y] = move(1100 * scale, 0);
  const names = `${nameOf(net, net.gateOf(a))} 至 ${nameOf(net, net.gateOf(b))}`;
  return {
    ...BASE,
    slug: `${SLUG}/${a}-${b}`,
    chapters: [
      { kind: "break", title: "点断" },
      ...(totals.bridge > 0 ? [{ kind: "setdown", title: "整车人被放下来" } as const] : []),
      ...(totals.reroute > 0 ? [{ kind: "reroute", title: "谁有路可转" } as const] : []),
      ...(totals.bridge > 0 ? [{ kind: "dispatch", title: "派巴士" } as const] : []),
    ],
    broken: { title: `${names}断了`, lines: ["假设是平常工作日的早上 8 点，列车可以在两端掉头。", ""] },
    warnings,
    camera: { center: [middle[0] + x, middle[1] + y], zoom, pitch: 54, bearing },
    phoneShift: move((warnings.length ? -4200 : -2720) * scale, 0), // 有警告时文字比较长
    panelShift: move(0, 760 * scale),
    metresPerPerson: Math.min(0.8 * Math.max(1, scale), (MODEL.tallest * scale) / Math.max(1, tallest)),
  };
}

/** 同一条线上连续的几段轨道，从一端到另一端的月台 */
export type Section = readonly string[];

/** 两个月台之间的整段；不同线、不相连就是 null */
export function sectionBetween(net: Network, a: string, b: string): Section | null {
  const line = net.stations.get(a)?.line;
  if (!line || a === b || net.stations.get(b)?.line !== line) return null;
  const ids = [...net.stations.values()].filter((s) => s.line === line).map((s) => s.id);
  const [i, j] = [ids.indexOf(a), ids.indexOf(b)].sort((x, y) => x - y) as [number, number];
  const section = ids.slice(i, j + 1);
  return section.slice(1).every((id, k) => net.tracks.has(trackKey(section[k]!, id))) ? section : null;
}

export const tracksOf = (section: Section): Pair[] => section.slice(1).map((id, i) => [section[i]!, id]);

/** 网址里的 KJ14-KJ15（一段）或 KJ25-KJ28（一整段）；不对就是 null */
export function sectionFromSlug(net: Network, slug: string): Section | null {
  const [head, pair] = slug.split("/");
  const [a, b] = (pair ?? "").split("-");
  return head === SLUG && a && b ? sectionBetween(net, a, b) : null;
}

export const isSandboxSlug = (slug: string): boolean => slug.split("/")[0] === SLUG;
