/** For the exam: the fingerprint of a prompt, and what counts as right. Every field must be right. */
import { createHash } from "node:crypto";
import type { NoticeReading } from "../src/reading/notice.ts";
import type { SpeechReading } from "../src/reading/speech.ts";
import { EFFORT, instructions, type Kind, MODEL } from "./prompts.ts";

/** Changing the prompt, the form, the model or the effort changes the fingerprint */
export const fingerprint = (kind: Kind, words = instructions(kind)): string =>
  createHash("sha256").update(JSON.stringify([MODEL, EFFORT, words])).digest("hex");

export interface SpeechAnswer {
  now: number | null;
  arriving: { buses: number | null; in_min: number | null }[];
  duration_min: number | null;
  round_trip_min: number | null;
}

/** Which fields are wrong. Empty means all right */
export function wrongInSpeech(got: SpeechAnswer | SpeechReading, want: SpeechAnswer): string[] {
  const batches = (a: SpeechAnswer["arriving"]) => JSON.stringify(a.map((b) => [b.in_min, b.buses]).sort((x, y) => (x[0] ?? -1) - (y[0] ?? -1) || (x[1] ?? -1) - (y[1] ?? -1)));
  const wrong: string[] = [];
  for (const k of ["now", "duration_min", "round_trip_min"] as const) if (got[k] !== want[k]) wrong.push(k);
  if (batches(got.arriving) !== batches(want.arriving)) wrong.push("arriving");
  return wrong;
}

export interface NoticeAnswer {
  status: string;
  from_gombak: string | null;
  from_putra: string | null;
  bus: readonly [string, string] | null;
}

export const noticeAnswerOf = (r: NoticeReading): NoticeAnswer => ({
  status: r.status, from_gombak: r.from_gombak, from_putra: r.from_putra, bus: r.bus && [r.bus.from, r.bus.to],
});

/** The two ends of the bus can be in either order */
export function wrongInNotice(got: NoticeAnswer, want: NoticeAnswer): string[] {
  const wrong = (["status", "from_gombak", "from_putra"] as const).filter((k) => got[k] !== want[k]) as string[];
  const ends = (b: NoticeAnswer["bus"]) => JSON.stringify(b && [...b].sort());
  if (ends(got.bus) !== ends(want.bus)) wrong.push("bus");
  return wrong;
}
