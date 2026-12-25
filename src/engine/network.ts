/**
 * Whole-network calculation (F6): after a cut, who is unaffected, who can switch lines, and who needs a shuttle.
 *
 * Pure functions, no drawing and no network. Same method as reference/network.py.
 * A platform is not a gate: Ampang and Sri Petaling share the gates AG01 to AG11.
 */

export interface Station {
  id: string;
  gate: string;
  name: string;
  line: string;
  lat: number;
  lon: number;
}

export interface Track {
  from: string;
  to: string;
  minutes: number;
}

/** People going from one gate to another on an ordinary day */
export interface Trip {
  from: string;
  to: string;
  count: number;
}

export type Pair = readonly [string, string];
export type Kind = "ok" | "reroute" | "bridge";

/** People who need a shuttle: where they board, where they get off, how many in a day */
export interface Leg {
  from: string;
  to: string;
  count: number;
}

export interface Split {
  /** Lines up one to one with the trips passed in */
  kinds: Kind[];
  legs: Leg[];
  totals: Record<Kind, number>;
}

/** The tracks that are cut, keyed by trackKey */
export type Closure = ReadonlySet<string>;

export interface Tree {
  minutes: Map<string, number>;
  previous: Map<string, string>;
}

interface Link {
  to: string;
  minutes: number;
  /** Key of a rail track. Walking transfers are null and are never cut */
  track: string | null;
}

const NO_CLOSURE: Closure = new Set();

export const trackKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export class Network {
  readonly stations = new Map<string, Station>();
  /** Gate -> platforms, sorted */
  readonly platforms = new Map<string, string[]>();
  readonly tracks = new Map<string, Pair>();
  /** Travel time on each track, in minutes */
  readonly trackMinutes = new Map<string, number>();
  private readonly links = new Map<string, Link[]>();
  /** Paths without a cut never change, so work them out once */
  private readonly normalTrees = new Map<string, Tree>();

  constructor(stations: readonly Station[], tracks: readonly Track[], transfers: readonly Track[]) {
    for (const s of stations) {
      if (this.stations.has(s.id)) throw new Error(`Duplicate station: ${s.id}`);
      this.stations.set(s.id, s);
      this.links.set(s.id, []);
      const same = this.platforms.get(s.gate);
      if (same) same.push(s.id);
      else this.platforms.set(s.gate, [s.id]);
    }
    for (const list of this.platforms.values()) list.sort();
    for (const t of tracks) {
      const key = trackKey(t.from, t.to);
      this.tracks.set(key, [t.from, t.to]);
      this.trackMinutes.set(key, t.minutes);
      this.connect(t, key);
    }
    for (const t of transfers) this.connect(t, null);
  }

  private connect({ from, to, minutes }: Track, track: string | null): void {
    const a = this.links.get(from);
    const b = this.links.get(to);
    if (!a || !b) throw new Error(`Station not found: ${a ? to : from}`);
    if (!(minutes >= 0)) throw new Error(`Bad travel time from ${from} to ${to}: ${minutes}`);
    a.push({ to, minutes, track });
    b.push({ to: from, minutes, track });
  }

  gateOf(platform: string): string {
    const s = this.stations.get(platform);
    if (!s) throw new Error(`Platform not found: ${platform}`);
    return s.gate;
  }

  platformsAt(gate: string): readonly string[] {
    const p = this.platforms.get(gate);
    if (!p) throw new Error(`Gate not found: ${gate}`);
    return p;
  }

  /** Tracks shared by two lines are cut together */
  close(pairs: readonly Pair[]): Closure {
    const gates = new Set<string>();
    for (const [a, b] of pairs) {
      if (!this.tracks.has(trackKey(a, b))) throw new Error(`No track between ${a} and ${b}`);
      gates.add(trackKey(this.gateOf(a), this.gateOf(b)));
    }
    const out = new Set<string>();
    for (const [key, [a, b]] of this.tracks) {
      if (gates.has(trackKey(this.gateOf(a), this.gateOf(b)))) out.add(key);
    }
    return out;
  }

  /** Shortest time from one gate to every platform */
  tree(gate: string, closed: Closure = NO_CLOSURE): Tree {
    if (closed.size > 0) return this.search(gate, closed);
    let t = this.normalTrees.get(gate);
    if (!t) {
      t = this.search(gate, closed);
      this.normalTrees.set(gate, t);
    }
    return t;
  }

  private search(gate: string, closed: Closure): Tree {
    const minutes = new Map<string, number>();
    const previous = new Map<string, string>();
    const heap = new Heap();
    for (const p of this.platformsAt(gate)) {
      minutes.set(p, 0);
      heap.push([0, p]);
    }
    for (let top = heap.pop(); top; top = heap.pop()) {
      const [d, here] = top;
      if (d > minutes.get(here)!) continue;
      for (const link of this.links.get(here)!) {
        if (link.track !== null && closed.has(link.track)) continue;
        const next = d + link.minutes;
        if (next < (minutes.get(link.to) ?? Infinity) - 1e-9) {
          minutes.set(link.to, next);
          previous.set(link.to, here);
          heap.push([next, link.to]);
        }
      }
    }
    return { minutes, previous };
  }

  /** Time to a gate and the platforms passed. Infinity and an empty path if it cannot be reached. */
  path(tree: Tree, gate: string): { minutes: number; platforms: string[] } {
    let end: string | undefined;
    let best = Infinity;
    for (const p of this.platformsAt(gate)) {
      const m = tree.minutes.get(p) ?? Infinity;
      if (m < best) {
        best = m;
        end = p;
      }
    }
    const platforms: string[] = [];
    for (let p = end; p !== undefined; p = tree.previous.get(p)) platforms.push(p);
    return { minutes: best, platforms: platforms.reverse() };
  }
}

/**
 * Sorts trips into three kinds.
 *
 * People who need a shuttle are counted at the last station before the break on their usual path, not where they entered.
 * limit: up to this many extra minutes counts as being able to switch lines.
 */
export function splitTrips(net: Network, trips: readonly Trip[], closed: Closure, limit: number): Split {
  if (!(limit >= 0)) throw new Error(`The limit for switching lines cannot be ${limit}`);
  const kinds: Kind[] = [];
  const totals: Record<Kind, number> = { ok: 0, reroute: 0, bridge: 0 };
  const legs = new Map<string, Leg>();
  const cutTrees = new Map<string, Tree>();
  for (const trip of trips) {
    const usual = net.path(net.tree(trip.from), trip.to);
    const p = usual.platforms;
    let first = -1;
    let last = -1;
    for (let i = 0; i + 1 < p.length; i++) {
      if (closed.has(trackKey(p[i]!, p[i + 1]!))) {
        if (first < 0) first = i;
        last = i;
      }
    }
    let kind: Kind = "ok";
    if (first >= 0) {
      let cut = cutTrees.get(trip.from);
      if (!cut) {
        cut = net.tree(trip.from, closed);
        cutTrees.set(trip.from, cut);
      }
      kind = net.path(cut, trip.to).minutes - usual.minutes <= limit ? "reroute" : "bridge";
    }
    if (kind === "bridge") {
      const from = net.gateOf(p[first]!);
      const to = net.gateOf(p[last + 1]!);
      const key = `${from}>${to}`;
      const leg = legs.get(key);
      if (leg) leg.count += trip.count;
      else legs.set(key, { from, to, count: trip.count });
    }
    kinds.push(kind);
    totals[kind] += trip.count;
  }
  return { kinds, legs: [...legs.values()], totals };
}

/** How many people wait for a shuttle at each station */
export function boardings(legs: readonly Leg[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of legs) out.set(l.from, (out.get(l.from) ?? 0) + l.count);
  return out;
}

type Item = readonly [minutes: number, platform: string];

/** Break ties by platform id, so the result is always the same */
const before = (a: Item, b: Item): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

class Heap {
  private readonly items: Item[] = [];

  push(item: Item): void {
    const h = this.items;
    let i = h.length;
    h.push(item);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!before(item, h[up]!)) break;
      h[i] = h[up]!;
      i = up;
    }
    h[i] = item;
  }

  pop(): Item | undefined {
    const h = this.items;
    const top = h[0];
    const item = h.pop();
    if (item === undefined || h.length === 0) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= h.length) break;
      if (child + 1 < h.length && before(h[child + 1]!, h[child]!)) child++;
      if (!before(h[child]!, item)) break;
      h[i] = h[child]!;
      i = child;
    }
    h[i] = item;
    return top;
  }
}
