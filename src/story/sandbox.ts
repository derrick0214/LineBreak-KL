/** Your own cut: the camera and the text are worked out from that track. */
import { type Kind, type Network, type Pair, trackKey } from "../engine/network";
import { nameOf } from "./moment";
import type { Story } from "./stories";

/** Which way the camera looks, with downtown behind if possible */
const CITY_GATE = "KJ13";

const SLUG = "pick";

const BASE: Story = {
  slug: SLUG,
  date: "Cut a line",
  usual: { title: "Cut any segment", when: "Just after 8 am on an ordinary weekday" },
  chapters: [{ kind: "usual", title: "Cut any segment" }],
  startMin: 8 * 60,
  durationMin: 120,
  broken: { title: "", lines: ["", ""] },
  ifSent: "If {buses} at 8:00",
  warnings: [],
  bearing: 52,
};

/** Nothing cut yet: look at all of KL */
export const PICKING: Story = BASE;

export function storyForCut(net: Network, [a, b]: Pair, totals: Record<Kind, number>, warnings: readonly string[]): Story {
  const [from, to] = [net.stations.get(a)!, net.stations.get(b)!];
  const middle: [number, number] = [(from.lon + to.lon) / 2, (from.lat + to.lat) / 2];

  // Lay the break sideways, then look from the side that has downtown behind it
  const city = net.stations.get(net.platformsAt(CITY_GATE)[0]!)!;
  const degrees = (x: number, y: number) => (Math.atan2(x, y) * 180) / Math.PI;
  const toCity = degrees(city.lon - middle[0], city.lat - middle[1]);
  const across = degrees(to.lon - from.lon, to.lat - from.lat) + 90;
  const bearing = (Math.cos(((across - toCity) * Math.PI) / 180) >= 0 ? across : across + 180 + 360) % 360;
  const names = `${nameOf(net, net.gateOf(a))} to ${nameOf(net, net.gateOf(b))}`;
  return {
    ...BASE,
    slug: `${SLUG}/${a}-${b}`,
    chapters: [
      { kind: "break", title: "Line cut" },
      ...(totals.bridge > 0 ? [{ kind: "setdown", title: "Trains emptied" } as const] : []),
      ...(totals.reroute > 0 ? [{ kind: "reroute", title: "Who can switch" } as const] : []),
      ...(totals.bridge > 0 ? [{ kind: "dispatch", title: "Send buses" } as const] : []),
    ],
    section: names,
    broken: { title: `${names} is cut`, lines: ["This assumes 8 am on an ordinary weekday, with trains able to turn back at both ends.", ""] },
    warnings,
    bearing,
  };
}

/** Tracks in a row on one line, as platforms from one end to the other */
export type Section = readonly string[];

/** The whole section between two platforms. null if they are on different lines or not connected */
export function sectionBetween(net: Network, a: string, b: string): Section | null {
  const line = net.stations.get(a)?.line;
  if (!line || a === b || net.stations.get(b)?.line !== line) return null;
  const ids = [...net.stations.values()].filter((s) => s.line === line).map((s) => s.id);
  const [i, j] = [ids.indexOf(a), ids.indexOf(b)].sort((x, y) => x - y) as [number, number];
  const section = ids.slice(i, j + 1);
  return section.slice(1).every((id, k) => net.tracks.has(trackKey(section[k]!, id))) ? section : null;
}

export const tracksOf = (section: Section): Pair[] => section.slice(1).map((id, i) => [section[i]!, id]);

/** KJ14-KJ15 (one segment) or KJ25-KJ28 (a section) from the URL. null if it is not valid */
export function sectionFromSlug(net: Network, slug: string): Section | null {
  const [head, pair] = slug.split("/");
  const [a, b] = (pair ?? "").split("-");
  return head === SLUG && a && b ? sectionBetween(net, a, b) : null;
}

export const isSandboxSlug = (slug: string): boolean => slug.split("/")[0] === SLUG;
