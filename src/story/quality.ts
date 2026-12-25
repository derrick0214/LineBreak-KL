/** 某条线的站到站资料齐不齐。从资料算，不写死是哪条线。 */
import type { Network, Trip } from "../engine/network";

/** 线内的站对，少过几成有资料就要警告 */
const ENOUGH = 0.5;

export interface Quality {
  /** 线内的站对，几成有资料 */
  inside: number;
  /** 有没有跟其他线之间的行程 */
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

/** 要警告什么；资料够用就是空的 */
export function warningsFor(name: string, q: Quality): string[] {
  const out: string[] = [];
  if (q.inside < ENOUGH) {
    out.push(`${name} line data is incomplete: only about ${Math.round(q.inside * 100)}% of station pairs on the line have counts. The real number needing a shuttle is higher, so do not use this to decide how many buses to send.`);
  }
  if (!q.crossing) {
    out.push(`${name} line data has no trips to or from other lines, so only trips within the line are counted. The real number needing a shuttle is higher.`);
  }
  return out;
}
