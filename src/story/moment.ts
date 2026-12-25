/**
 * Numbers for the hour when people are let off: how many at each station, and how many on trains across the network.
 * All of it is simulated: usual numbers × that hour's share, then the calculations in src/engine.
 */
import { type Closure, type Network, type Split, trackKey, type Trip } from "../engine/network";
import type { Plan } from "../engine/plan";

/** How many people at which minute */
export interface Wave {
  minute: number;
  people: number;
}

/** People who need a shuttle at one station in this hour */
export interface Pillar {
  gate: string;
  name: string;
  /** A turn-back station is where trains reverse and everyone has to get off */
  turnback: boolean;
  people: number;
  /** Carried by shuttle trains */
  byTrain: number;
  /** Not carried by trains, so waiting for a bus */
  waiting: number;
  /** People let off by each train that turns back */
  landings: Wave[];
  /** People carried by each shuttle train */
  departures: Wave[];
}

/**
 * plan: one hour without buses. arrivals: when the trains that turn back arrive, the last one at minute 60.
 * departures: when shuttle trains leave, also ending at minute 60. Empty if there are none.
 */
export function pillarsOf(
  net: Network,
  plan: Plan,
  turnbacks: readonly string[],
  arrivals: readonly number[],
  departures: readonly number[],
): Pillar[] {
  const step = 60 / plan.steps.length;
  /** Total people from the start to a given minute */
  const upTo = (minute: number, perHour: (s: Plan["steps"][number]) => number) =>
    plan.steps.reduce((n, s) => n + (perHour(s) * Math.min(step, Math.max(0, minute - s.at))) / 60, 0);
  const waves = (times: readonly number[], perHour: (s: Plan["steps"][number]) => number): Wave[] =>
    times.map((minute, i) => ({ minute, people: upTo(minute, perHour) - upTo(times[i - 1] ?? 0, perHour) }));
  return [...plan.steps[0]!.demand.keys()].map((gate) => {
    const all = (s: Plan["steps"][number]) => s.demand.get(gate)!;
    // With spare room, trains also take people already waiting, so this can be negative
    const left = (s: Plan["steps"][number]) => s.need.get(gate)! - (s.caughtUp.get(gate)! * 60) / step;
    const people = upTo(60, all);
    const waiting = upTo(60, left);
    return {
      gate,
      name: nameOf(net, gate),
      turnback: turnbacks.includes(gate),
      people,
      byTrain: people - waiting,
      waiting,
      landings: waves(arrivals, all),
      departures: waves(departures, (s) => all(s) - left(s)),
    };
  });
}

/** CGC has the wrong case in the data */
export const nameOf = (net: Network, gate: string): string =>
  net.stations.get(net.platformsAt(gate)[0]!)!.name.replace("Cgc", "CGC");

/** Minutes in the hour when a train comes, at the interval of that time. The last one counts as minute 60, so the numbers add up. */
export function runTimes(startMin: number, everyMin: (minute: number) => number): number[] {
  const out: number[] = [];
  for (let m = everyMin(startMin); m < 60 - 1e-6; m += everyMin(startMin + m)) out.push(m);
  // If the last train is too close to minute 60, merge the two
  if (out.length > 1 && 60 - out.at(-1)! < everyMin(startMin + 59) / 2) out.pop();
  return [...out, 60];
}

/** Share of entries at the affected stations that are at these stations */
export function entryShare(trips: readonly Trip[], some: readonly string[], all: readonly string[]): number {
  let part = 0;
  let total = 0;
  for (const t of trips) {
    if (all.includes(t.from)) total += t.count;
    if (some.includes(t.from)) part += t.count;
  }
  return part / total;
}

/**
 * How many people are sitting in trains on each track in each direction at one moment. The key is "platform>platform".
 *
 * People = people passing per hour × travel time on that track. Nobody is drawn on the break.
 * Past the break, only the part that shuttle trains can carry still counts (crossed, 0 to 1).
 */
export function peopleOnTracks(
  net: Network,
  trips: readonly Trip[],
  split: Split,
  closed: Closure,
  hourShare: number,
  crossed: number,
): Map<string, number> {
  const out = new Map<string, number>();
  const cutTrees = new Map<string, ReturnType<Network["tree"]>>();
  trips.forEach((trip, i) => {
    if (trip.count === 0) return;
    let tree = net.tree(trip.from);
    if (split.kinds[i] === "reroute") {
      tree = cutTrees.get(trip.from) ?? net.tree(trip.from, closed);
      cutTrees.set(trip.from, tree);
    }
    const p = net.path(tree, trip.to).platforms;
    let perHour = trip.count * hourShare;
    let passed = false;
    for (let j = 0; j + 1 < p.length; j++) {
      const key = trackKey(p[j]!, p[j + 1]!);
      if (!net.tracks.has(key)) continue;
      if (closed.has(key)) {
        if (!passed) perHour *= crossed;
        passed = true;
        continue;
      }
      const minutes = tree.minutes.get(p[j + 1]!)! - tree.minutes.get(p[j]!)!;
      const way = `${p[j]}>${p[j + 1]}`;
      out.set(way, (out.get(way) ?? 0) + (perHour * minutes) / 60);
    }
  });
  return out;
}
