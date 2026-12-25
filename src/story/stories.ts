/** How each disruption is told: chapters, text and camera. Numbers come from the data and are not written here. */
import type { IncidentId } from "../engine/scenarios";
import type { ChapterKind } from "./timeline";

export interface Story {
  /** Used in the URL */
  slug: string;
  date: string;
  usual: { title: string; when: string };
  chapters: readonly { kind: ChapterKind; title: string }[];
  /** Letting people off and sending buses both start at this minute (from midnight) */
  startMin: number;
  /** Expected repair time, the panel's first choice */
  durationMin: number;
  /** The chapter where the line is cut */
  /** Your own cut: the first and last station of the break */
  section?: string;
  broken: { title: string; lines: readonly [string, string] };
  /** The chapter where buses go out, saying what it assumes. {buses} becomes "6 buses go out" */
  ifSent: string;
  /** Warnings that must always be seen */
  warnings: readonly string[];
  /** The break itself is disputed, so the plan assumes the line stayed cut */
  disputed?: true;
  /** Which way the camera looks (degrees) */
  bearing: number;
}

const FULL = [
  { kind: "break", title: "Power lost" },
  { kind: "setdown", title: "Trains emptied" },
] as const;

export const STORIES: Record<IncidentId, Story> = {
  A: {
    slug: "2026-11-26",
    date: "26 Nov",
    usual: { title: "An ordinary Thursday", when: "Just after 8 am" },
    chapters: [{ kind: "usual", title: "Before" }, ...FULL, { kind: "dispatch", title: "Send buses" }],
    startMin: 8 * 60,
    durationMin: 120,
    broken: {
      title: "26 November: the track loses power",
      lines: ["No through trains between Lembah Subang and Subang Jaya.", "There is no official start time. Passengers were posting about it by 6:33 am."],
    },
    ifSent: "If {buses} at 8:00",
    warnings: [],
    // Seen from the west: Lembah Subang on the left, Subang Jaya on the right, downtown in the distance
    bearing: 90,
  },
  B: {
    slug: "2026-12-08",
    date: "8 Dec",
    usual: { title: "An ordinary Tuesday", when: "Just after 9 am" },
    chapters: [
      { kind: "usual", title: "Before" },
      { kind: "notices", title: "Notices keep changing" },
      { kind: "dispatch", title: "Send buses" },
    ],
    startMin: 10 * 60 + 20,
    durationMin: 180,
    broken: { title: "8 December: signal fault", lines: ["", ""] },
    ifSent: "If the line stays cut from 10:20 and {buses} at once",
    disputed: true,
    warnings: ["The 11:06 statement says service was restored at 10:00. If that is true, these buses are not needed. This follows the turn-back notices."],
    // Seen from the south: Lembah Subang on the left, Taman Jaya on the right. Turned a little so the northward stretch after Taman Jaya does not run straight up the screen
    bearing: 352,
  },
  C: {
    slug: "2026-05-12",
    date: "12 May",
    usual: { title: "An ordinary Tuesday", when: "Just after 6 pm" },
    chapters: [
      { kind: "usual", title: "Before" },
      { kind: "break", title: "Train stops" },
      { kind: "setdown", title: "Commuters let off" },
      { kind: "dispatch", title: "Send buses" },
    ],
    startMin: 18 * 60 + 34,
    durationMin: 180,
    broken: {
      title: "12 May: a train stops at Pasar Seni",
      lines: ["6:34 pm. No through trains between Bangsar and KL Sentral.", "Shuttles ran until the end of service."],
    },
    ifSent: "If {buses} at 18:34",
    warnings: [],
    // Seen from the south-east: Bangsar on the left, KL Sentral on the right
    bearing: 318,
  },
  D: {
    slug: "2026-05-28",
    date: "28 May",
    usual: { title: "An ordinary Thursday", when: "Just after 8 am" },
    chapters: [
      { kind: "usual", title: "Before" },
      { kind: "break", title: "Derailment" },
      { kind: "setdown", title: "Trains emptied" },
      { kind: "reroute", title: "Who can switch" },
      { kind: "dispatch", title: "Send buses" },
    ],
    startMin: 8 * 60,
    durationMin: 180,
    broken: {
      title: "28 May: a train derails",
      lines: ["Two lines are cut at once, from Pudu to Cheras and to Pandan Jaya.", "Passengers reported an accident near Chan Sow Lin at 6:15 am. There is no official time."],
    },
    ifSent: "If {buses} at 8:00",
    warnings: ["The day before was a holiday, so the usual numbers are rough.", "This is the morning break. By the afternoon a shuttle train ran from Maluri to Chan Sow Lin."],
    // Seen from the south-east, with downtown behind
    bearing: 300,
  },
};
