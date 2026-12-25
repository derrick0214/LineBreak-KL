import { describe, expect, it } from "vitest";
import { loadDay } from "../src/story/incident";
import { minuteOf, statusAt } from "../src/story/notices";
import { frameAt } from "../src/story/timeline";
import { base, incident, read } from "./helpers";

const day = await loadDay(base, read, "B");
const at = (time: string) => statusAt(day.notices, minuteOf(time));

describe("notices of 8 December", () => {
  it("every notice is kept as it is, none missing and no word changed", () => {
    expect(at("23:59").shown.map((n) => [n.time, n.what])).toEqual(incident("B").timeline.map((n) => [n.time, n.what]));
  });

  it("reads the section out of the text", () => {
    expect(day.notices.map((n) => n.section)).toEqual([
      null, ["KJ21", "KJ24"], ["KJ21", "KJ22"], ["KJ20", "KJ25"], ["KJ21", "KJ22"], ["KJ20", "KJ25"], null, null, null,
    ]);
  });

  it("trains slow down first, then turn back at both ends", () => {
    expect(at("09:00").mode).toBe("none");
    expect(at("09:16")).toMatchObject({ mode: "slow", slow: null }); // if no place is given, draw nothing
    expect(at("09:30")).toMatchObject({ mode: "slow", slow: ["KJ21", "KJ24"], split: null });
    expect(at("10:20")).toMatchObject({ mode: "split", split: ["KJ20", "KJ25"], claims: null });
  });

  it("a contradiction is shown as it is, without picking a side: both stay until service is restored", () => {
    for (let m = minuteOf("11:06"); m < minuteOf("14:12"); m++) {
      const s = statusAt(day.notices, m);
      expect(s.mode).toBe("conflict");
      expect(s.claims!.map((n) => n.state)).toEqual(["conflict", "split"]);
      expect(s.split).toEqual(["KJ20", "KJ25"]);
    }
    expect(at("11:06").claims!.map((n) => n.time)).toEqual(["11:06", "10:20"]);
    expect(at("12:34").claims!.map((n) => n.time)).toEqual(["11:06", "12:34"]); // The other side is updated to its latest statement
  });

  it("once service is officially restored, both are put away", () => {
    expect(at("14:12")).toMatchObject({ mode: "restored", claims: null, split: null, slow: null });
  });

  it("every notice stays up for at least 2 seconds", () => {
    const seconds = new Map<string, number>();
    const { start, end } = day.chapters.find((c) => c.kind === "notices")!;
    for (let t = start; t < end; t += 0.1) {
      const { noticeMinute } = frameAt(t, day.chapters, day.notices, 180);
      const latest = statusAt(day.notices, noticeMinute!).shown.at(-1);
      if (latest) seconds.set(latest.time, (seconds.get(latest.time) ?? 0) + 0.1);
    }
    expect(seconds.size).toBe(day.notices.length);
    for (const [time, s] of seconds) expect(s, time).toBeGreaterThan(2);
  });
});
