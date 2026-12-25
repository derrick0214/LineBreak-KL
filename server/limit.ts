/** Anyone can press the button on a public site, so AI calls are limited to protect the quota. After the limit the form can still be filled in by hand. */
const HOUR = 3_600_000;

export interface Limits {
  /** Calls per hour from one network. Many people share one at the contest, so not too small */
  perVisitor: number;
  /** Calls in 24 hours for everyone */
  perDay: number;
}

export function limiter({ perVisitor, perDay }: Limits, now: () => number = Date.now) {
  let day: number[] = [];
  const visitors = new Map<string, number[]>();
  /** Counts one call and returns null if allowed, otherwise the reason */
  return (visitor: string): string | null => {
    const t = now();
    day = day.filter((x) => t - x < 24 * HOUR);
    for (const [who, times] of visitors) {
      const recent = times.filter((x) => t - x < HOUR);
      if (recent.length) visitors.set(who, recent);
      else visitors.delete(who);
    }
    const mine = visitors.get(visitor) ?? [];
    if (day.length >= perDay) return "The AI has reached its daily limit. Please fill in the form yourself.";
    if (mine.length >= perVisitor) return "Too many AI requests this hour. Please fill in the form yourself.";
    day.push(t);
    visitors.set(visitor, [...mine, t]);
    return null;
  };
}
