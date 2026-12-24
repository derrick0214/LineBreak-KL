/** 考试用：提示词的指纹，和怎样算对。全部栏位都对才算对一题。 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { NoticeReading } from "../src/reading/notice.ts";
import type { SpeechReading } from "../src/reading/speech.ts";
import { EFFORT, type Kind, MODEL, TASKS } from "./prompts.ts";

/** 提示词、表格、模型、思考深度，改了任何一样，指纹就不同 */
export function fingerprint(kind: Kind, task: { system: string; schema: z.ZodType } = TASKS[kind]): string {
  const all = JSON.stringify([MODEL, EFFORT, task.system, z.toJSONSchema(task.schema)]);
  return createHash("sha256").update(all).digest("hex");
}

export interface SpeechAnswer {
  now: number | null;
  arriving: { buses: number | null; in_min: number | null }[];
  duration_min: number | null;
  round_trip_min: number | null;
}

/** 哪几格错了；空的就是全对 */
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

/** 巴士两端不分先后 */
export function wrongInNotice(got: NoticeAnswer, want: NoticeAnswer): string[] {
  const wrong = (["status", "from_gombak", "from_putra"] as const).filter((k) => got[k] !== want[k]) as string[];
  const ends = (b: NoticeAnswer["bus"]) => JSON.stringify(b && [...b].sort());
  if (ends(got.bus) !== ends(want.bus)) wrong.push("bus");
  return wrong;
}
