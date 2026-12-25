import { describe, expect, it } from "vitest";
import { loadDay } from "../src/story/incident";
import { runTimes } from "../src/story/moment";
import { clockText, durationOf, frameAt, pillarAt, waitingAt, wholeWaiting } from "../src/story/timeline";
import { base, IDS, read, sum } from "./helpers";

const days = await Promise.all(IDS.map((id) => loadDay(base, read, id)));
const A = days[0]!;
const frame = (t: number) => frameAt(t, A.chapters, A.notices, 120);

it("每个站在等的人都是整数，加起来刚好是总数，而且只差不到 1 人", () => {
  for (const d of days) {
    const { plan } = d.dispatch({ ...d.defaults, buses: [{ count: 3, arrivesAt: 0 }] });
    for (let m = 0; m <= 120; m += 1.7) {
      const whole = wholeWaiting(plan, m);
      const exact = [...whole.keys()].map((g) => waitingAt(plan, g, m));
      expect(sum(whole.values())).toBe(Math.round(sum(exact)));
      [...whole.values()].forEach((n, i) => {
        expect(Number.isInteger(n)).toBe(true);
        expect(Math.abs(n - exact[i]!)).toBeLessThan(1);
      });
    }
  }
});

describe("时间轴", () => {
  it.each(days.map((d) => [d.id, d] as const))("%s：每一段接着上一段，最后一段是派巴士", (_, d) => {
    d.chapters.forEach((c, i) => expect(c.start).toBe(i ? d.chapters[i - 1]!.end : 0));
    expect(d.chapters.at(-1)!.kind).toBe("dispatch");
  });

  it("11 月 26 日：先看到平常，再停在 9 点，最后走完预计的时长", () => {
    expect(frame(0)).toMatchObject({ kind: "usual", fly: 0, cut: 0, broken: 0, trains: 0, dispatch: 0 });
    expect(frame(44.9)).toMatchObject({ kind: "setdown", fly: 1, cut: 1, broken: 1, trains: 1, minute: 60, replay: 1, dispatch: 0 });
    expect(frame(47)).toMatchObject({ kind: "dispatch", trains: 0, replay: 0, dispatch: 1, busMinute: 0 });
    for (const minutes of [60, 120, 180]) expect(frameAt(72, A.chapters, A.notices, minutes).busMinute).toBe(minutes);
    expect(frame(-5)).toEqual(frame(0));
    expect(frame(999)).toEqual(frame(durationOf(A.chapters)));
  });

  it("开头几秒看整个半岛，断线之前已经到 KL", () => {
    expect(frame(0).far).toBe(1);
    expect(frame(4).far).toBe(0);
    expect(frame(44.9).far).toBe(0);
  });

  it("时钟", () => {
    expect([480, 504.5, 540, 1114, 1445].map(clockText)).toEqual(["8:00", "8:24", "9:00", "18:34", "0:05"]);
  });

  it("班次照当时的间隔，最后一班在第 60 分钟", () => {
    expect(runTimes(480, () => 12)).toEqual([12, 24, 36, 48, 60]);
    // 晚上 7 点后班次变疏
    expect(runTimes(1114, (m) => (m < 1140 ? 4 : 7))).toEqual([4, 8, 12, 16, 20, 24, 28, 35, 42, 49, 56, 60]);
  });
});

describe.each(days.filter((d) => d.chapters.some((c) => c.kind === "setdown")).map((d) => [d.id, d] as const))("%s：人柱跟着列车长高", (_, d) => {
  const { start, end } = d.chapters.find((c) => c.kind === "setdown")!;
  const { pillars } = d.peak(d.defaults);

  it("开始前没有人柱，最后的数字就是计算结果", () => {
    for (const p of pillars) {
      expect(pillarAt(p, start, start).people).toBe(0);
      const last = pillarAt(p, end, start);
      expect(last.people).toBeCloseTo(p.people, 6);
      expect(last.carried).toBeCloseTo(p.byTrain, 6);
      expect(last.waiting).toBeCloseTo(p.waiting, 6);
    }
  });

  it("人数和载走的人只会增加，载走的不会多过放下来的", () => {
    for (const p of pillars) {
      let last = { people: 0, carried: 0 };
      for (let t = start; t <= end; t += 0.1) {
        const now = pillarAt(p, t, start);
        expect(now.people).toBeGreaterThanOrEqual(last.people - 1e-9);
        expect(now.carried).toBeGreaterThanOrEqual(last.carried - 1e-9);
        expect(now.waiting).toBeGreaterThanOrEqual(0);
        last = now;
      }
    }
    expect(sum(pillars.map((p) => p.people))).toBeGreaterThan(1000);
  });
});
