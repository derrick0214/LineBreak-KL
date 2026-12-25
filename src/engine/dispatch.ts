/**
 * Dispatch (F4) and the rolling backlog (F12).
 * Same as split_fair and split_ours in reference/dispatch.py and roll in reference/network.py.
 */

/** A way to dispatch: people per hour at each station, number of buses, people per hour per bus -> buses per station */
export type Assign = (need: ReadonlyMap<string, number>, buses: number, capacity: number) => Map<string, number>;

/**
 * The method in use. Every station with demand gets its minimum first. Then each next bus goes where it can be filled best, and among
 * equals to the station with the most people per bus already sent, so the wait is shared.
 * Stops once everyone is covered. The remaining buses stay in reserve.
 *
 * People per bus alone would be simpler, but it sometimes sends a bus for the last few people of a station while another station
 * could have filled it, and then more people wait in total.
 *
 * need: people per hour at each station. capacity: people per hour per bus
 */
export const assignFairly = (need: ReadonlyMap<string, number>, buses: number, capacity: number, floor: number): Map<string, number> =>
  // A hair of tolerance, so that rounding does not decide between equals
  assign(need, buses, capacity, floor, (n, sent) => n / Math.max(sent, 1), 1 + 1e-9);

/**
 * The old method, kept for comparing: the same, but among equals the longest queue always goes first,
 * so one station can wait hours longer than the others.
 */
export const assignBuses = (need: ReadonlyMap<string, number>, buses: number, capacity: number, floor: number): Map<string, number> =>
  assign(need, buses, capacity, floor, (n, sent) => Math.max(0, n - sent * capacity), 1);

function assign(
  need: ReadonlyMap<string, number>,
  buses: number,
  capacity: number,
  floor: number,
  /** Decides between stations where the next bus carries equally many: people there per hour, buses already sent */
  claim: (people: number, sent: number) => number,
  margin: number,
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
    let bestClaim = 0;
    for (const [s, n] of need) {
      const sent = out.get(s)!;
      const gain = Math.min(capacity, Math.max(0, n - sent * capacity));
      if (gain > bestGain || (gain === bestGain && gain > 0 && claim(n, sent) > bestClaim * margin)) {
        best = s;
        bestGain = gain;
        bestClaim = claim(n, sent);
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
