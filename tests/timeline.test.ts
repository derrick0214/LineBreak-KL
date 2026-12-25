import { describe, expect, it } from "vitest";
import { loadDay } from "../src/story/incident";
import { runTimes } from "../src/story/moment";
import { clockText, durationOf, frameAt, pillarAt, waitingAt, wholeWaiting } from "../src/story/timeline";
import { base, IDS, read, sum } from "./helpers";

const days = await Promise.all(IDS.map((id) => loadDay(base, read, id)));
const A = days[0]!;
const frame = (t: number) => frameAt(t, A.chapters, A.notices, 120);

it("people waiting are whole numbers at every station, add up to the total, and are off by less than 1", () => {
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

describe("timeline", () => {
  it.each(days.map((d) => [d.id, d] as const))("%s: each part follows the one before, and the last one is sending buses", (_, d) => {
    d.chapters.forEach((c, i) => expect(c.start).toBe(i ? d.chapters[i - 1]!.end : 0));
    expect(d.chapters.at(-1)!.kind).toBe("dispatch");
  });

  it("26 November: an ordinary day first, then stops at 9:00, and ends after the expected time", () => {
    expect(frame(0)).toMatchObject({ kind: "usual", fly: 0, cut: 0, broken: 0, trains: 0, dispatch: 0 });
    expect(frame(44.9)).toMatchObject({ kind: "setdown", fly: 1, cut: 1, broken: 1, trains: 1, minute: 60, replay: 1, dispatch: 0 });
    expect(frame(47)).toMatchObject({ kind: "dispatch", trains: 0, replay: 0, dispatch: 1, busMinute: 0 });
    for (const minutes of [60, 120, 180]) expect(frameAt(72, A.chapters, A.notices, minutes).busMinute).toBe(minutes);
    expect(frame(-5)).toEqual(frame(0));
    expect(frame(999)).toEqual(frame(durationOf(A.chapters)));
  });

  it("the first seconds show the whole peninsula, and KL is reached before the cut", () => {
    expect(frame(0).far).toBe(1);
    expect(frame(4).far).toBe(0);
    expect(frame(44.9).far).toBe(0);
  });

  it("clock", () => {
    expect([480, 504.5, 540, 1114, 1445].map(clockText)).toEqual(["8:00", "8:24", "9:00", "18:34", "0:05"]);
  });

  it("trains come at the interval of that time, the last one at minute 60", () => {
    expect(runTimes(480, () => 12)).toEqual([12, 24, 36, 48, 60]);
    // Trains come less often after 7 pm
    expect(runTimes(1114, (m) => (m < 1140 ? 4 : 7))).toEqual([4, 8, 12, 16, 20, 24, 28, 35, 42, 49, 56, 60]);
  });
});

describe.each(days.filter((d) => d.chapters.some((c) => c.kind === "setdown")).map((d) => [d.id, d] as const))("%s: columns grow with the trains", (_, d) => {
  const { start, end } = d.chapters.find((c) => c.kind === "setdown")!;
  const { pillars } = d.peak(d.defaults);

  it("no columns before the start, and the last number is the calculated one", () => {
    for (const p of pillars) {
      expect(pillarAt(p, start, start).people).toBe(0);
      const last = pillarAt(p, end, start);
      expect(last.people).toBeCloseTo(p.people, 6);
      expect(last.carried).toBeCloseTo(p.byTrain, 6);
      expect(last.waiting).toBeCloseTo(p.waiting, 6);
    }
  });

  it("people let off and people carried only go up, and no more are carried than were let off", () => {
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
