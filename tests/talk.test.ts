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

describe("90 秒故事", () => {
  it("刚好 90 秒，一段接一段", () => {
    TALK.forEach((c, i) => expect(c.start).toBe(i ? TALK[i - 1]!.end : 0));
    expect(TALK.at(-1)!.end).toBe(90);
    expect(at(999)).toEqual(at(90));
  });

  it("换场时全黑，其他时候看得清楚", () => {
    for (const t of [60, 75]) expect(at(t).black).toBe(1);
    for (const t of [0, 20, 40, 50, 59, 61, 68, 74, 76, 90]) expect(at(t).black).toBe(0);
  });

  it("同一场里，画面不会往回跳", () => {
    let last = at(0);
    for (let t = 0; t <= 60; t += 0.1) {
      const now = at(t);
      expect(now.frame.t).toBeGreaterThanOrEqual(last.frame.t - 1e-9);
      last = now;
    }
  });

  it("放人那段结束时，人已经全部落下", () => {
    const { day, frame } = at(39.99);
    for (const p of day.peak(day.defaults).pillars) expect(pillarAt(p, frame.t, frame.hourStart).people).toBeCloseTo(p.people, 0);
  });

  it("最后一段所有动画停下", () => {
    expect(at(76).frame).toEqual(at(89).frame);
  });

  it("示范那句话确认后，就是公告里的 6 辆和原本的假设", () => {
    expect(settings.said).toEqual(days.A.defaults);
    for (const quote of [HEARD.now_quote!, HEARD.round_trip_quote!]) expect(reallySaid(SAID, quote)).toBe(true);
  });

  it("考试成绩跟结果档一样", () => {
    const { ai, rules, total } = JSON.parse(readFileSync("exam/results/speech_blind.json", "utf8"));
    expect(EXAM).toEqual({ ai, rules, total });
  });
});

describe("演讲稿里的数字", () => {
  const { A, B } = days;
  it("11 月 26 日", () => {
    expect([...A.usual.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(30_000);
    expect(Math.round(A.entryShare * 100)).toBe(36);
    // “约六成或以上”在整个方向范围里都成立
    for (const cityShare of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const { demandShare } = A.peak({ ...A.defaults, cityShare });
      expect(demandShare).toBeGreaterThan(0.595);
    }
  });

  it("12 月 8 日：6 辆剩五千多人，要 22 至 52 辆；36 辆不够", () => {
    const left = (count: number) => B.dispatch({ ...B.defaults, buses: [{ count, arrivesAt: 0 }] }).plan;
    expect(left(6).backlogAtEnd).toBeGreaterThan(5000);
    expect(left(6).busesNeeded).toEqual({ min: 22, max: 52 });
    expect(settings.enough.buses).toEqual([{ count: 52, arrivesAt: 0 }]);
    for (const s of left(52).steps) for (const n of s.backlog.values()) expect(n).toBeLessThan(1);
    expect(left(36).backlogAtEnd).toBeGreaterThan(800);
  });
});
