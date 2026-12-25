/**
 * Dispatch (F4) and the rolling backlog (F12).
 * Same as split_ours in reference/dispatch.py and roll in reference/network.py.
 */

/** A way to dispatch: people per hour at each station, number of buses, people per hour per bus -> buses per station */
export type Assign = (need: ReadonlyMap<string, number>, buses: number, capacity: number) => Map<string, number>;

/**
 * Give every station with demand its minimum first, then send each next bus where it carries the most extra people.
 * Stop once everyone is covered. The remaining buses stay in reserve.
 *
 * need: people per hour at each station. capacity: people per hour per bus
 */
export function assignBuses(
  need: ReadonlyMap<string, number>,
  buses: number,
  capacity: number,
  floor: number,
): Map<string, number> {
  if (!Number.isInteger(buses) || buses < 0) throw new Error(`Bad number of buses: ${buses}`);
  if (!(capacity > 0)) throw new Error(`Bus capacity must be above 0: ${capacity}`);
  if (!Number.isInteger(floor) || floor < 0) throw new Error(`Bad minimum: ${floor}`);
  const out = new Map<string, number>([...need.keys()].map((s) => [s, 0]));
  let spare = buses;
  const busiest = [...need].sort((a, b) => b[1] - a[1]);
  for (let round = 0; round < floor; round++) {
    for (const [s, n] of busiest) {
      if (spare > 0 && n > 0) {
        out.set(s, out.get(s)! + 1);
        spare--;
      }
    }
  }
  for (; spare > 0; spare--) {
    let best: string | undefined;
    let bestGain = 0;
    let bestRest = 0;
    for (const [s, n] of need) {
      const rest = Math.max(0, n - out.get(s)! * capacity);
      const gain = Math.min(capacity, rest);
      // On a tie, send it to the station with the most people left
      if (gain > bestGain || (gain === bestGain && rest > bestRest)) {
        best = s;
        bestGain = gain;
        bestRest = rest;
      }
    }
    if (best === undefined) break;
    out.set(best, out.get(best)! + 1);
  }
  return out;
}

/** For comparison: whole buses by proportion, always adding up to buses. Same as split_by_weight in reference/dispatch.py. */
export function splitByWeight(weights: ReadonlyMap<string, number>, buses: number): Map<string, number> {
  const total = [...weights.values()].reduce((a, b) => a + b, 0);
  if (!(total > 0)) throw new Error("weights must add up to more than 0");
  const exact = [...weights].map(([s, w]) => [s, (w / total) * buses] as const);
  const out = new Map(exact.map(([s, x]) => [s, Math.floor(x)]));
  const spare = buses - [...out.values()].reduce((a, b) => a + b, 0);
  const byRest = [...exact].sort(([s, x], [r, y]) => y - Math.floor(y) - (x - Math.floor(x)) || (s < r ? -1 : 1));
  for (const [s] of byRest.slice(0, spare)) out.set(s, out.get(s)! + 1);
  return out;
}

/** People still waiting after a step = max(0, waiting before + new arrivals − capacity in place) */
export const stillWaiting = (people: number, capacity: number): number => Math.max(0, people - capacity);
