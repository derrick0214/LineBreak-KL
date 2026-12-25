/**
 * Notices: who said what and when, listed as they came.
 * If two official statements disagree, keep both until service is officially restored. We do not choose which is true.
 */
import type { Network } from "../engine/network";
import type { IncidentNotice } from "../engine/scenarios";

export interface Notice extends IncidentNotice {
  /** Minutes from midnight */
  minute: number;
  /** The section a notice mentions: the two stations furthest apart on one line. null if none. */
  section: readonly [string, string] | null;
}

export type Mode = "none" | "slow" | "split" | "conflict" | "restored";

export interface Status {
  mode: Mode;
  /** Notices up to this moment, oldest first */
  shown: Notice[];
  /** The section where trains are driven manually and slowly */
  slow: Notice["section"];
  /** The section with trains turning back at both ends */
  split: Notice["section"];
  /** The minute this state began */
  since: number;
  /** The two that disagree: one says restored, one says trains still turn back */
  claims: readonly [Notice, Notice] | null;
}

export const minuteOf = (time: string): number => {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) throw new Error(`Bad time format: ${time}`);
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
      // Still not settled: a new turn-back notice only updates one side of the story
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
