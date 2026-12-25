/** Whether a line's station-to-station data is complete. Worked out from the data, no line is hard-coded. */
import type { Network, Trip } from "../engine/network";

/** Warn when less than this share of station pairs on the line has data */
const ENOUGH = 0.5;

export interface Quality {
  /** Share of station pairs on the line that have data */
  inside: number;
  /** Whether there are trips to or from other lines */
  crossing: boolean;
}

export function qualityOf(net: Network, trips: readonly Trip[]): Map<string, Quality> {
  const gates = new Map<string, Set<string>>();
  for (const s of net.stations.values()) {
    const g = gates.get(s.line);
    if (g) g.add(s.gate);
    else gates.set(s.line, new Set([s.gate]));
  }
  return new Map(
    [...gates].map(([line, own]) => {
      let inside = 0;
      let crossing = false;
      for (const t of trips) {
        const [a, b] = [own.has(t.from), own.has(t.to)];
        if (a && b) inside++;
        else if (a || b) crossing = true;
      }
      return [line, { inside: inside / (own.size * (own.size - 1)), crossing }];
    }),
  );
}

/** What to warn about. Empty if the data is good enough */
export function warningsFor(name: string, q: Quality): string[] {
  const out: string[] = [];
  if (q.inside < ENOUGH) {
    out.push(`${name} line data is incomplete: only about ${Math.round(q.inside * 100)}% of station pairs have counts. The real need is higher, so do not plan buses from this.`);
  }
  if (!q.crossing) {
    out.push(`${name} line data has no trips to or from other lines, so only trips within the line are counted. The real need is higher.`);
  }
  return out;
}
