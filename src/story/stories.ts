/** 每场断线怎么讲：章节、文字、镜头。数字都从资料算，不写在这里。 */
import type { IncidentId } from "../engine/scenarios";
import type { ChapterKind } from "./timeline";

export interface Story {
  /** 网址用 */
  slug: string;
  date: string;
  usual: { title: string; when: string };
  chapters: readonly { kind: ChapterKind; title: string }[];
  /** 放人和派车都从这一分钟开始算（从午夜算起） */
  startMin: number;
  /** 预计要修多久，面板一开始的选择 */
  durationMin: number;
  /** 断了的那一章 */
  broken: { title: string; lines: readonly [string, string] };
  /** 派巴士那一章，说明这是假设什么。{buses} 会换成「6 buses go out」 */
  ifSent: string;
  /** 一定要让人看到的提醒 */
  warnings: readonly string[];
  /** 断口本身有争议，派车是假设它一直断着 */
  disputed?: true;
  /** 镜头朝哪个方向看（度） */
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
    // 从西边望过去：Lembah Subang 在左，Subang Jaya 在右，市中心在远处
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
    // 从南边望过去：Lembah Subang 在左，Taman Jaya 在右
    bearing: 8,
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
    // 从东南边望过去：Bangsar 在左，KL Sentral 在右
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
    // 从东南边望过去，市中心在后面
    bearing: 300,
  },
};
