/** Where the trains that turn back and the shuttle trains are at this moment. Their look is in lrt.ts. */
import type { Network } from "../engine/network";
import { trackKey } from "../engine/network";
import type { RoutePath, Stretch } from "./geometry";
import type { Train } from "./lrt";

/** A row of stations: minutes from the first one, and metres along the route */
export interface Run {
  path: RoutePath;
  minutes: number[];
  metres: number[];
}

export function runAlong(net: Network, stretches: ReadonlyMap<string, Stretch>, stations: readonly string[]): Run {
  const minutes = [0];
  const metres: number[] = [];
  let path: RoutePath | undefined;
  for (let i = 0; i + 1 < stations.length; i++) {
    const key = trackKey(stations[i]!, stations[i + 1]!);
    const s = stretches.get(key);
    if (!s) throw new Error(`No track between ${stations[i]} and ${stations[i + 1]}`);
    const [start, end] = net.tracks.get(key)![0] === stations[i] ? [s.from, s.to] : [s.to, s.from];
    if (i === 0) metres.push(start);
    metres.push(end);
    minutes.push(minutes[i]! + net.trackMinutes.get(key)!);
    path = s.route.path;
  }
  if (!path) throw new Error("At least two stations are needed");
  return { path, minutes, metres };
}

/**
 * Shuttle trains: if the data names only the two ends, fill in the stations between, one run each way.
 * Interchanges have platforms on several lines, so first find the line with platforms at both ends. lines: the lines the break runs through.
 */
export function shuttleRuns(net: Network, stretches: ReadonlyMap<string, Stretch>, gates: readonly string[], lines: readonly string[]): Run[] {
  for (const line of lines) {
    const ids = [...net.stations.values()].filter((s) => s.line === line).map((s) => s.id);
    const [i, j] = [gates[0]!, gates.at(-1)!].map((g) => ids.findIndex((id) => net.gateOf(id) === g)) as [number, number];
    if (i < 0 || j < 0 || i === j) continue;
    const between = ids.slice(Math.min(i, j), Math.max(i, j) + 1);
    return [between, [...between].reverse()].map((list) => runAlong(net, stretches, list));
  }
  return [];
}

export const runMinutes = (run: Run): number => run.minutes.at(-1)!;

/** Draws a train some minutes from the first station. room: metres to stop short of the first station, so it does not run into the column. */
function trainAt(run: Run, minute: number, length: number, room: number, leaving: boolean): Train {
  const i = Math.max(1, run.minutes.findIndex((m) => m >= minute));
  const f = (minute - run.minutes[i - 1]!) / (run.minutes[i]! - run.minutes[i - 1]!);
  const middle = run.metres[i - 1]! + (run.metres[i]! - run.metres[i - 1]!) * f;
  // The nose must not pass the last station
  const [first, last] = [run.metres[0]!, run.metres.at(-1)!];
  const [low, high] = first < last ? [first + room, last] : [last, first - room];
  const start = Math.max(low, Math.min(high - length, middle - length / 2));
  return { path: run.path, from: start, length: Math.min(length, high - start), way: first < last === leaving ? 1 : -1, away: Math.abs(middle - first) };
}

/** Every train reaches the first station, lets people off and runs back. times: minutes when they arrive. */
export function turningTrains(run: Run, now: number, times: readonly number[], length: number, room: number): Train[] {
  const far = runMinutes(run);
  return times.filter((t) => Math.abs(t - now) <= far).map((t) => trainAt(run, Math.abs(t - now), length, room, t < now));
}

/** Shuttle trains: leave the first station at a fixed interval after the start */
export function shuttleTrains(run: Run, now: number, everyMin: number, length: number): Train[] {
  const out: Train[] = [];
  for (let start = everyMin; start <= now; start += everyMin) {
    if (now - start <= runMinutes(run)) out.push(trainAt(run, now - start, length, 0, true));
  }
  return out;
}
