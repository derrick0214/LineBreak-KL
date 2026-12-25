/** Anyone can press the button on a public site, so AI calls are limited to protect the quota. After the limit the form can still be filled in by hand. */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface Limits {
  /** Calls from one visitor */
  visitor: { minute: number; hour: number };
  /**
   * Calls from everyone together. The counts are in memory and start over when the service restarts,
   * so the hourly one also caps what can be used right after a restart.
   */
  everyone: { minute: number; hour: number; day: number };
}

/** The live site. Many people share one network at the contest, so an hour is not too small */
export const LIVE: Limits = { visitor: { minute: 5, hour: 30 }, everyone: { minute: 20, hour: 60, day: 200 } };

/** One home connection owns a whole block of IPv6 addresses, so count the block and not the single address */
export function visitorKey(address: string): string {
  if (!address.includes(":") || address.startsWith("::ffff:")) return address.replace("::ffff:", "");
  const [head, tail] = address.split("::") as [string, string?];
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const full = tail === undefined ? front : [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back];
  return full.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}

export function limiter({ visitor: one, everyone }: Limits, now: () => number = Date.now) {
  let all: number[] = [];
  const visitors = new Map<string, number[]>();
  const within = (times: readonly number[], span: number) => times.filter((x) => now() - x < span).length;
  /** Counts one call and returns null if allowed, otherwise the reason */
  return (address: string): string | null => {
    const t = now();
    all = all.filter((x) => t - x < DAY);
    for (const [who, times] of visitors) {
      const recent = times.filter((x) => t - x < HOUR);
      if (recent.length) visitors.set(who, recent);
      else visitors.delete(who);
    }
    const visitor = visitorKey(address);
    const mine = visitors.get(visitor) ?? [];
    if (all.length >= everyone.day) return "The AI has reached its daily limit. Please fill in the form yourself.";
    if (within(mine, MINUTE) >= one.minute) return "Too many AI requests. Wait a minute, or fill in the form yourself.";
    if (mine.length >= one.hour) return "Too many AI requests this hour. Please fill in the form yourself.";
    if (within(all, MINUTE) >= everyone.minute || within(all, HOUR) >= everyone.hour) return "The AI is busy with other visitors. Please fill in the form yourself.";
    all.push(t);
    visitors.set(visitor, [...mine, t]);
    return null;
  };
}
