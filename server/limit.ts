/** 公开的网址谁都能按，所以 AI 有次数上限，免得额度被用光。到了上限还是可以自己填。 */
const HOUR = 3_600_000;

export interface Limits {
  /** 同一个网络，一小时几次。比赛现场很多人共用一个网络，所以不能太小。 */
  perVisitor: number;
  /** 全部人，24 小时几次 */
  perDay: number;
}

export function limiter({ perVisitor, perDay }: Limits, now: () => number = Date.now) {
  let day: number[] = [];
  const visitors = new Map<string, number[]>();
  /** 可以问就记一次，回 null；不行就回原因 */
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
