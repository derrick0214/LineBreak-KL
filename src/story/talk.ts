/**
 * 90 秒故事：把 11 月 26 日和 12 月 8 日的重播剪在一起，用来演讲和录像。
 * 跟重播一样，画面只由「第几秒」决定。数字全部从 Day 算，不写在这里。
 */
import { applySpeech, draftOf, type SpeechReading } from "../reading/speech";
import type { Day, Settings } from "./incident";
import { type Chapter, clamp01, durationOf, type Frame, frameAt } from "./timeline";

export type Act = "usual" | "break" | "setdown" | "ask" | "buses" | "six" | "more" | "real";

const ACTS: readonly [Act, string, number][] = [
  ["usual", "Before", 10],
  ["break", "Power lost", 10],
  ["setdown", "Trains emptied", 20],
  ["ask", "One sentence", 10],
  ["buses", "Send buses", 10],
  ["six", "Only 6 buses", 8],
  ["more", "Call for help", 7],
  ["real", "The real loss", 15],
];

/** 给时间轴用的章节 */
export const TALK: (Chapter & { act: Act })[] = [];
for (const [act, title, seconds] of ACTS) {
  const start = TALK.at(-1)?.end ?? 0;
  TALK.push({ act, title, start, end: start + seconds, kind: "usual" });
}

/** 示范的一句话。reading 是 ILMU（ilmu-glm-5.3）2026-12-25 真的回答，没有改过。 */
export const SAID = "Sekarang ada 6 bas je, 来回一趟大概 30 分钟";
/** 给看不懂的人 */
export const SAID_IN_ENGLISH = "Only 6 buses right now, a round trip is about 30 minutes";
export const HEARD: SpeechReading = {
  now: 6,
  now_quote: "Sekarang ada 6 bas je",
  arriving: [],
  duration_min: null,
  duration_quote: null,
  round_trip_min: 30,
  round_trip_quote: "来回一趟大概 30 分钟",
  unsure: null,
};

/** exam/results/speech_blind.json */
export const EXAM = { ai: 17, rules: 1, total: 18 };

export interface TalkDays {
  /** 11 月 26 日 */
  A: Day;
  /** 12 月 8 日 */
  B: Day;
}

export interface TalkFrame {
  act: Act;
  index: number;
  /** 这一段开始后几秒 */
  since: number;
  day: Day;
  settings: Settings;
  frame: Frame;
  /** 右边说话的表开到几成 */
  room: number;
  /** 0 = 看得到，1 = 全黑。换场时用。 */
  black: number;
}

/** 换场时黑掉和亮起来各几秒 */
const BLINK = 0.5;
/** 人柱最高的一刻 */
const PEAK = 44.9;

export interface TalkSettings {
  /** 调度员说的话，确认后变成的设定 */
  said: Settings;
  /** 12 月 8 日，公告里的巴士 */
  six: Settings;
  /** 12 月 8 日，一开始就有足够的巴士：最忙时最多需要几辆就几辆 */
  enough: Settings;
}

export function talkSettings({ A, B }: TalkDays): TalkSettings {
  const { settings: said } = applySpeech(draftOf(HEARD), A.defaults, A.limits.busCycleMin);
  if (!said) throw new Error("示范的那句话不能用");
  const most = B.dispatch(B.defaults).plan.busesNeeded.max;
  return { said, six: B.defaults, enough: { ...B.defaults, buses: [{ count: most, arrivesAt: 0 }] } };
}

export function talkAt(second: number, { A, B }: TalkDays, { said, six, enough }: TalkSettings): TalkFrame {
  const t = Math.min(durationOf(TALK), Math.max(0, second));
  const index = TALK.findLastIndex((c) => t >= c.start);
  const { act, start, end } = TALK[index]!;
  const since = t - start;
  const length = end - start;
  const show = (day: Day, settings: Settings, at: number) => ({ day, settings, frame: frameAt(at, day.chapters, day.notices, settings.durationMin) });
  /** 派巴士那一章，走到几成 */
  const dispatch = (day: Day, settings: Settings, done: number) => {
    const c = day.chapters.at(-1)!;
    return show(day, settings, c.start + (c.end - c.start) * clamp01(done));
  };
  const scene = () => {
    switch (act) {
      case "usual":
      case "break":
        return show(A, said, t);
      case "setdown":
        return show(A, said, Math.min(PEAK, start + since * 1.1)); // 快一点点，最后一班车才来得及放完人
      case "ask":
      case "real":
        return show(A, said, PEAK);
      case "buses":
        return dispatch(A, said, since / (length - 1));
      case "six":
        return dispatch(B, six, 0.08 + since / (length - 1));
      case "more":
        return dispatch(B, enough, 0.08 + since / (length - 1));
    }
  };
  const cuts = TALK.filter((c) => c.act === "six" || c.act === "real").map((c) => c.start);
  const near = Math.min(...cuts.map((c) => Math.abs(t - c)));
  const room = act === "ask" ? clamp01(since) * clamp01((length - since) / 0.8) : 0;
  return { act, index, since, ...scene(), room: room * room * (3 - 2 * room), black: 1 - clamp01(near / BLINK) };
}
