import { describe, expect, it } from "vitest";
import { loadNov26 } from "../src/story/nov26";
import { CHAPTERS, clockText, DURATION, frameAt, pillarAt } from "../src/story/timeline";
import { base, read } from "./helpers";

const day = await loadNov26(base, read);
const m = { ...day, ...day.peak(day.defaults) };
const frame = (t: number) => frameAt(t, 120);
const seconds = Array.from({ length: DURATION * 10 + 1 }, (_, i) => i / 10);

describe("时间轴", () => {
  it("每一段接着上一段，中间没有空隙", () => {
    CHAPTERS.forEach((c, i) => expect(c.start).toBe(i ? CHAPTERS[i - 1]!.end : 0));
  });

  it("先看到平常，再停在 9 点，最后走完预计的时长", () => {
    expect(frame(0)).toMatchObject({ chapter: 0, fly: 0, cut: 0, broken: 0, trains: 0, dispatch: 0 });
    expect(frame(44.9)).toMatchObject({ chapter: 2, fly: 1, cut: 1, broken: 1, trains: 1, minute: 60, replay: 1, dispatch: 0 });
    expect(frame(47)).toMatchObject({ chapter: 3, trains: 0, replay: 0, dispatch: 1, busMinute: 0 });
    for (const minutes of [60, 120, 180]) expect(frameAt(DURATION, minutes).busMinute).toBe(minutes);
    expect(frame(-5)).toEqual(frame(0));
    expect(frame(999)).toEqual(frame(DURATION));
  });

  it("时钟", () => {
    expect([-9, 0, 24.5, 60, 130].map(clockText)).toEqual(["8:00", "8:00", "8:24", "9:00", "10:10"]);
  });
});

describe("人柱跟着列车长高", () => {
  it("8 点前没有人柱", () => {
    for (const p of m.pillars) expect(pillarAt(p, 20, m.headwayMin, m.trainEveryMin).people).toBe(0);
  });

  it("最后的数字就是计算结果", () => {
    for (const p of m.pillars) {
      const end = pillarAt(p, DURATION, m.headwayMin, m.trainEveryMin);
      expect(end.people).toBeCloseTo(p.people, 6);
      expect(end.carried).toBeCloseTo(p.byTrain, 6);
      expect(end.waiting).toBeCloseTo(p.waiting, 6);
    }
  });

  it("人数和载走的人只会增加，载走的不会多过放下来的", () => {
    for (const p of m.pillars) {
      let last = { people: 0, carried: 0 };
      for (const t of seconds) {
        const now = pillarAt(p, t, m.headwayMin, m.trainEveryMin);
        expect(now.people).toBeGreaterThanOrEqual(last.people);
        expect(now.carried).toBeGreaterThanOrEqual(last.carried);
        expect(now.waiting).toBeGreaterThanOrEqual(0);
        last = now;
      }
    }
  });
});
