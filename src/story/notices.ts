/**
 * 公告：几时说了什么，照原样排出来。
 * 两份官方说法对不上时，两份都留着，直到官方宣布恢复。这里不选哪一份是真的。
 */
import type { Network } from "../engine/network";
import type { IncidentNotice } from "../engine/scenarios";

export interface Notice extends IncidentNotice {
  /** 从午夜算起几分钟 */
  minute: number;
  /** 公告里提到的路段：同一条线上最远的两个站。没提到就是 null。 */
  section: readonly [string, string] | null;
}

export type Mode = "none" | "slow" | "split" | "conflict" | "restored";

export interface Status {
  mode: Mode;
  /** 到这一刻为止的公告，旧的在前 */
  shown: Notice[];
  /** 人工驾驶、列车慢的路段 */
  slow: Notice["section"];
  /** 列车在两端折返的路段 */
  split: Notice["section"];
  /** 状态从第几分钟开始 */
  since: number;
  /** 互相矛盾的两份：说已恢复的、说还在折返的 */
  claims: readonly [Notice, Notice] | null;
}

export const minuteOf = (time: string): number => {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) throw new Error(`时间格式不对：${time}`);
  return h! * 60 + m!;
};

export function readNotices(net: Network, line: string, list: readonly IncidentNotice[]): Notice[] {
  const stations = [...net.stations.values()].filter((s) => s.line === line);
  return list
    .map((n) => {
      const named = stations.filter((s) => n.what.includes(s.name));
      const [first, last] = [named[0], named.at(-1)];
      return {
        ...n,
        minute: minuteOf(n.time),
        section: first && last && first !== last ? ([first.id, last.id] as const) : null,
      };
    })
    .sort((a, b) => a.minute - b.minute);
}

export function statusAt(notices: readonly Notice[], minute: number): Status {
  const shown = notices.filter((n) => n.minute <= minute);
  const s: Status = { mode: "none", shown, slow: null, split: null, since: -Infinity, claims: null };
  let lastSplit: Notice | null = null;
  for (const n of shown) {
    if (n.state === "restored") {
      Object.assign(s, { mode: "restored", slow: null, split: null, claims: null, since: n.minute });
      lastSplit = null;
      continue;
    }
    if (n.state === "split" && n.section) lastSplit = n;
    if (n.state === "conflict" && lastSplit) {
      Object.assign(s, { mode: "conflict", slow: n.section, claims: [n, lastSplit], since: n.minute });
    } else if (s.claims) {
      // 矛盾还没解开：新的折返公告只是另一边的说法更新了
      if (lastSplit) s.claims = [s.claims[0], lastSplit];
    } else if (n.state === "split") {
      if (s.mode !== "split") s.since = n.minute;
      s.mode = "split";
      s.split = n.section ?? s.split;
      s.slow = null;
    } else if (n.state === "slow") {
      if (s.mode !== "slow") s.since = n.minute;
      s.mode = "slow";
      s.slow = n.section ?? s.slow;
    }
  }
  return s;
}
