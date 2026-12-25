/**
 * The 90-second story: cuts together the replays of 26 November and 8 December, for the talk and the video.
 * Like the replays, the picture depends only on the second. Every number comes from Day and none is written here.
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
  ["more", "Get help", 7],
  ["real", "The real loss", 15],
];

/** Chapters for the timeline */
export const TALK: (Chapter & { act: Act })[] = [];
for (const [act, title, seconds] of ACTS) {
  const start = TALK.at(-1)?.end ?? 0;
  TALK.push({ act, title, start, end: start + seconds, kind: "usual" });
}

/** The example sentence, Malay and Chinese on purpose. reading is ILMU's (ilmu-glm-5.3) real answer on 2026-12-25, unchanged. */
export const SAID = "Sekarang ada 6 bas je, \u6765\u56de\u4e00\u8d9f\u5927\u6982 30 \u5206\u949f";
/** For people who cannot read it */
export const SAID_IN_ENGLISH = "Only 6 buses right now, a round trip is about 30 minutes";
export const HEARD: SpeechReading = {
  now: 6,
  now_quote: "Sekarang ada 6 bas je",
  arriving: [],
  duration_min: null,
  duration_quote: null,
  round_trip_min: 30,
  round_trip_quote: "\u6765\u56de\u4e00\u8d9f\u5927\u6982 30 \u5206\u949f",
  unsure: null,
};

/** exam/results/speech_blind.json */
export const EXAM = { ai: 17, rules: 1, total: 18 };

export interface TalkDays {
  /** 26 November */
  A: Day;
  /** 8 December */
  B: Day;
}

export interface TalkFrame {
  act: Act;
  index: number;
  /** Seconds since this part began */
  since: number;
  day: Day;
  settings: Settings;
  frame: Frame;
  /** How far the form on the right has opened */
  room: number;
  /** 0 = visible, 1 = black. Used between days. */
  black: number;
}

/** Seconds to fade to black and back between days */
const BLINK = 0.5;
/** When the columns are tallest */
const PEAK = 44.9;

export interface TalkSettings {
  /** The settings after the controller's sentence is confirmed */
  said: Settings;
  /** 8 December, with the buses in the notice */
  six: Settings;
  /** 8 December with enough buses from the start: the most the peak could need */
  enough: Settings;
}

export function talkSettings({ A, B }: TalkDays): TalkSettings {
  const { settings: said } = applySpeech(draftOf(HEARD), A.defaults, A.limits.busCycleMin);
  if (!said) throw new Error("The example sentence cannot be used");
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
  /** How far through the bus chapter */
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
        return show(A, said, Math.min(PEAK, start + since * 1.1)); // Slightly faster, so the last train finishes letting people off in time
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
