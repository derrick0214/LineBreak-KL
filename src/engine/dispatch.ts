/**
 * 派车（F4）和滚动积压（F12）。
 * 跟 reference/dispatch.py 的 split_ours、reference/network.py 的 roll 一样。
 */

/**
 * 先给每个有需求的站保底，再把下一辆派去能多载最多人的站。
 * 全部够了就停，多的车留作后备。
 *
 * need：每站每小时人数；capacity：一辆车每小时载几人
 */
export function assignBuses(
  need: ReadonlyMap<string, number>,
  buses: number,
  capacity: number,
  floor: number,
): Map<string, number> {
  if (!Number.isInteger(buses) || buses < 0) throw new Error(`巴士数量不对：${buses}`);
  if (!(capacity > 0)) throw new Error(`巴士运力要大过 0：${capacity}`);
  if (!Number.isInteger(floor) || floor < 0) throw new Error(`保底数量不对：${floor}`);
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
      // 能多载的人一样多时，派去剩最多人的站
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

/** 每一步的积压 = max(0, 上一步积压 + 新到的人 − 已到岗运力) */
export function rollBacklog(arriving: readonly number[], capacity: readonly number[]): number[] {
  if (arriving.length !== capacity.length) throw new Error("人数和运力的步数不一样");
  let left = 0;
  return arriving.map((n, i) => (left = Math.max(0, left + n - capacity[i]!)));
}
