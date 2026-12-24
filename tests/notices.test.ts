import { describe, expect, it } from "vitest";
import { loadDay } from "../src/story/incident";
import { minuteOf, statusAt } from "../src/story/notices";
import { frameAt } from "../src/story/timeline";
import { base, incident, read } from "./helpers";

const day = await loadDay(base, read, "B");
const at = (time: string) => statusAt(day.notices, minuteOf(time));

describe("12 月 8 日的公告", () => {
  it("公告照原样，一份不少，一字不改", () => {
    expect(at("23:59").shown.map((n) => [n.time, n.what])).toEqual(incident("B").timeline.map((n) => [n.time, n.what]));
  });

  it("从文字读出路段", () => {
    expect(day.notices.map((n) => n.section)).toEqual([
      null, ["KJ21", "KJ24"], ["KJ21", "KJ22"], ["KJ20", "KJ25"], ["KJ21", "KJ22"], ["KJ20", "KJ25"], null, null, null,
    ]);
  });

  it("列车变慢，再到两端折返", () => {
    expect(at("09:00").mode).toBe("none");
    expect(at("09:16")).toMatchObject({ mode: "slow", slow: null }); // 没说在哪里，就不画
    expect(at("09:30")).toMatchObject({ mode: "slow", slow: ["KJ21", "KJ24"], split: null });
    expect(at("10:20")).toMatchObject({ mode: "split", split: ["KJ20", "KJ25"], claims: null });
  });

  it("矛盾照实显示，不自己选真相：直到恢复前，两份一直都在", () => {
    for (let m = minuteOf("11:06"); m < minuteOf("14:12"); m++) {
      const s = statusAt(day.notices, m);
      expect(s.mode).toBe("conflict");
      expect(s.claims!.map((n) => n.state)).toEqual(["conflict", "split"]);
      expect(s.split).toEqual(["KJ20", "KJ25"]);
    }
    expect(at("11:06").claims!.map((n) => n.time)).toEqual(["11:06", "10:20"]);
    expect(at("12:34").claims!.map((n) => n.time)).toEqual(["11:06", "12:34"]); // 另一边换成最新的说法
  });

  it("官方宣布恢复后，两份都放下", () => {
    expect(at("14:12")).toMatchObject({ mode: "restored", claims: null, split: null, slow: null });
  });

  it("每份公告都有至少 2 秒可以看", () => {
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
