import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reallySaid } from "../src/reading/speech";
import { loadDay } from "../src/story/incident";
import { EXAM, HEARD, SAID, TALK, talkAt, type TalkDays, talkSettings } from "../src/story/talk";
import { pillarAt } from "../src/story/timeline";
import { base, read } from "./helpers";

const days: TalkDays = { A: await loadDay(base, read, "A"), B: await loadDay(base, read, "B") };
const settings = talkSettings(days);
const at = (t: number) => talkAt(t, days, settings);

describe("the 90-second story", () => {
  it("exactly 90 seconds, one part after another", () => {
    TALK.forEach((c, i) => expect(c.start).toBe(i ? TALK[i - 1]!.end : 0));
    expect(TALK.at(-1)!.end).toBe(90);
    expect(at(999)).toEqual(at(90));
  });

  it("black between days and clear at all other times", () => {
    for (const t of [60, 75]) expect(at(t).black).toBe(1);
    for (const t of [0, 20, 40, 50, 59, 61, 68, 74, 76, 90]) expect(at(t).black).toBe(0);
  });

  it("within one day the picture never jumps back", () => {
    let last = at(0);
    for (let t = 0; t <= 60; t += 0.1) {
      const now = at(t);
      expect(now.frame.t).toBeGreaterThanOrEqual(last.frame.t - 1e-9);
      last = now;
    }
  });

  it("everyone has landed when the part about letting people off ends", () => {
    const { day, frame } = at(39.99);
    for (const p of day.peak(day.defaults).pillars) expect(pillarAt(p, frame.t, frame.hourStart).people).toBeCloseTo(p.people, 0);
  });

  it("every animation has stopped in the last part", () => {
    expect(at(76).frame).toEqual(at(89).frame);
  });

  it("confirming the example sentence gives the 6 buses in the notice and the original assumptions", () => {
    expect(settings.said).toEqual(days.A.defaults);
    for (const quote of [HEARD.now_quote!, HEARD.round_trip_quote!]) expect(reallySaid(SAID, quote)).toBe(true);
  });

  it("the exam score matches the results file", () => {
    const { ai, rules, total } = JSON.parse(readFileSync("exam/results/speech_blind.json", "utf8"));
    expect(EXAM).toEqual({ ai, rules, total });
  });
});

describe("numbers in the talk", () => {
  const { A, B } = days;
  it("26 November", () => {
    expect([...A.usual.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(30_000);
    expect(Math.round(A.entryShare * 100)).toBe(36);
    // "roughly 60% or more" holds for the whole range of directions
    for (const cityShare of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const { demandShare } = A.peak({ ...A.defaults, cityShare });
      expect(demandShare).toBeGreaterThan(0.595);
    }
  });

  it("8 December: 6 buses leave over five thousand, 22 to 52 are needed, and 36 are not enough", () => {
    const left = (count: number) => B.dispatch({ ...B.defaults, buses: [{ count, arrivesAt: 0 }] }).plan;
    expect(left(6).backlogAtEnd).toBeGreaterThan(5000);
    expect(left(6).busesNeeded).toEqual({ min: 22, max: 52 });
    expect(settings.enough.buses).toEqual([{ count: 52, arrivesAt: 0 }]);
    for (const s of left(52).steps) for (const n of s.backlog.values()) expect(n).toBeLessThan(1);
    expect(left(36).backlogAtEnd).toBeGreaterThan(800);
  });
});
