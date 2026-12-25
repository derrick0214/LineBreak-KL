/**
 * Anyone can press the button on a public site. There is no limit per person, only one for everyone in a day,
 * so that a script cannot use up the whole AI quota. After it the form can still be filled in by hand.
 * The count is in memory and starts over when the service restarts.
 */
const DAY = 24 * 3_600_000;

/** Calls in 24 hours for everyone together on the live site */
export const PER_DAY = 1000;

export function limiter(perDay: number, now: () => number = Date.now) {
  let calls: number[] = [];
  /** Counts one call and returns null if allowed, otherwise the reason */
  return (): string | null => {
    const t = now();
    calls = calls.filter((x) => t - x < DAY);
    if (calls.length >= perDay) return "The AI has reached its daily limit. Please fill in the form yourself.";
    calls.push(t);
    return null;
  };
}
