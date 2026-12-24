import { describe, expect, it } from "vitest";
import { assignBuses, splitByWeight, stillWaiting } from "../src/engine/dispatch";
import { boardings } from "../src/engine/network";
import { makePlan, type PlanInput } from "../src/engine/plan";
import { assumedValues, type IncidentId, incidentTrain } from "../src/engine/scenarios";
import { base, IDS, incident, readAnswer, splitIncident, sum } from "./helpers";

type Numbers = Record<string, number>;
interface Case {
  input: {
    incident: IncidentId;
    start_min: number;
    minutes: number;
    buses: [number, number][];
    train?: [string[], number, number];
    city_share?: number;
    cycle_min?: number;
  };
  output: {
    need_total: number;
    first_step_need_per_hour: Numbers;
    first_step_buses: Numbers;
    left_at_end: Numbers;
    left_at_end_total: number;
    buses_needed: [number, number];
    short: [number, number];
  };
}
const answers = await readAnswer<Record<string, Case>>("expected_plan.json");
const backlogAnswers = await readAnswer<Record<string, Case>>("expected_plan_backlog.json");
const splits = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await splitIncident(id)] as const)));

function planFor(id: IncidentId, change: Partial<PlanInput> = {}) {
  const { split, closed } = splits[id]!;
  return makePlan(base.net, {
    legs: split.legs,
    closed,
    startMin: 620,
    durationMin: 230,
    buses: [{ count: 6, arrivesAt: 0 }],
    train: null,
    hourShare: base.hourShare,
    ...assumedValues(base.assumptions, id),
    countWaiting: true,
    ...change,
  });
}

function planCase({ input: i }: Case, countWaiting: boolean) {
  return planFor(i.incident, {
    startMin: i.start_min,
    durationMin: i.minutes,
    buses: i.buses.map(([count, arrivesAt]) => ({ count, arrivesAt })),
    countWaiting,
    train: i.train ? { gates: i.train[0], everyMin: i.train[1], capacity: i.train[2] } : null,
    ...(i.city_share !== undefined && { cityShare: i.city_share }),
    ...(i.cycle_min !== undefined && { busCycleMin: i.cycle_min }),
  });
}

function expectClose(got: ReadonlyMap<string, number>, want: Numbers) {
  expect([...got.keys()].sort()).toEqual(Object.keys(want).sort());
  for (const [gate, n] of Object.entries(want)) expect(Math.abs(got.get(gate)! - n), gate).toBeLessThanOrEqual(1);
}

describe.each([
  { file: "expected_plan_backlog.json", cases: backlogAnswers, countWaiting: true },
  { file: "expected_plan.json", cases: answers, countWaiting: false },
])("跟 reference/$file 一致", ({ cases, countWaiting }) => {
  it("答案里有 10 个情况", () => expect(Object.keys(cases)).toHaveLength(10));

  it.each(Object.entries(cases))("%s", (_, c) => {
    const p = planCase(c, countWaiting);
    const want = c.output;
    expect(Math.abs(p.needTotal - want.need_total)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.backlogAtEnd - want.left_at_end_total)).toBeLessThanOrEqual(1);
    expectClose(p.steps[0]!.need, want.first_step_need_per_hour);
    expectClose(p.steps.at(-1)!.backlog, want.left_at_end);
    expect(Object.fromEntries(p.steps[0]!.buses)).toEqual(want.first_step_buses);
    expect([p.busesNeeded.min, p.busesNeeded.max]).toEqual(want.buses_needed);
    expect([p.busesShort.min, p.busesShort.max]).toEqual(want.short);
  });
});

describe("只要还有人在等，就不能有巴士闲着", () => {
  const idle = (p: ReturnType<typeof planFor>, buses: Case["input"]["buses"]) =>
    p.steps.map((s) => ({
      spare: buses.reduce((n, [count, at]) => n + (at <= s.at ? count : 0), 0) - sum(s.buses.values()),
      waiting: sum(s.backlog.values()),
    }));

  it.each(Object.entries(backlogAnswers))("%s", (_, c) => {
    for (const s of idle(planCase(c, true), c.input.buses)) if (s.spare > 0) expect(s.waiting).toBeLessThan(1e-6);
  });

  it("各种巴士数量和方向都一样", () => {
    const train = incidentTrain(incident("A"), 472);
    let spareSteps = 0;
    for (const cityShare of [0.2, 0.5, 0.8]) {
      for (let count = 0; count <= 40; count++) {
        const p = planFor("A", { startMin: 480, durationMin: 180, train, cityShare, buses: [{ count, arrivesAt: 0 }, { count: 3, arrivesAt: 40 }] });
        for (const s of idle(p, [[count, 0], [3, 40]])) {
          if (s.spare <= 0) continue;
          spareSteps++;
          expect(s.waiting).toBeLessThan(1e-6);
        }
      }
    }
    expect(spareSteps).toBeGreaterThan(0);
  });

  it("旧算法会犯这个错，所以只留给对照", () => {
    const c = answers["A_train_472"]!;
    expect(idle(planCase(c, false), c.input.buses).some((s) => s.spare > 0 && s.waiting > 100)).toBe(true);
  });
});

describe("三种派法", () => {
  // docs/FINDINGS.md 第 4 节：12 月 8 日，来回 70 分钟，每小时载不走的人
  it.each([[6, 1638, 1638, 1638], [18, 1251, 1165, 1041], [24, 1115, 1065, 743], [30, 1015, 966, 445], [36, 916, 866, 147]])(
    "%i 辆，跟 FINDINGS 的表一致",
    (buses, even, byEntries, ours) => {
      const { trips, split } = splits.B!;
      const share = sum(base.hourShare.slice(11, 14)) / 3;
      const need = new Map([...boardings(split.legs)].sort().map(([g, n]) => [g, n * share]));
      const entries = new Map([...need.keys()].map((g) => [g, sum(trips.filter((t) => t.from === g).map((t) => t.count))]));
      const perBus = (58 * 60) / 70;
      const left = (plan: Map<string, number>) => Math.round(sum([...need].map(([g, n]) => Math.max(0, n - plan.get(g)! * perBus))));
      expect(left(splitByWeight(new Map([...need.keys()].map((g) => [g, 1])), buses))).toBe(even);
      expect(left(splitByWeight(entries, buses))).toBe(byEntries);
      expect(left(assignBuses(need, buses, perBus, 1))).toBe(ours);
    },
  );
});

describe("派车方案", () => {
  it("incidents.json 的接驳列车跟标准答案的输入一样", () => {
    for (const [name, id] of [["A_train_472", "A"], ["C_train_472", "C"]] as const) {
      const [gates, everyMin, capacity] = answers[name]!.input.train!;
      expect(incidentTrain(incident(id), capacity)).toEqual({ gates, everyMin, capacity });
    }
    expect(incidentTrain(incident("B"), 472)).toBeNull();
  });

  it("改方向比例，总人数不变", () => {
    const total = (cityShare: number) => sum(planFor("A", { cityShare }).steps[0]!.demand.values());
    expect(total(0.2)).toBeCloseTo(total(0.5), 6);
    expect(total(0.8)).toBeCloseTo(total(0.5), 6);
  });

  it("有列车时，demand 不变，need 变少", () => {
    const without = planFor("A").steps[0]!;
    const withTrain = planFor("A", { train: incidentTrain(incident("A"), 472) }).steps[0]!;
    expect(withTrain.demand).toEqual(without.demand);
    expect(sum(withTrain.need.values())).toBeLessThan(sum(without.need.values()));
  });

  it("输入不对就报错，不猜", () => {
    expect(() => planFor("B", { busCycleMin: 0 })).toThrow("busCycleMin");
    expect(() => planFor("B", { cityShare: 1.2 })).toThrow("cityShare");
    expect(() => planFor("B", { buses: [{ count: -1, arrivesAt: 0 }] })).toThrow("巴士数量");
    expect(() => planFor("B", { buses: [{ count: 3, arrivesAt: NaN }] })).toThrow("几时到");
  });
});

describe("分车和积压", () => {
  const need = new Map([["a", 900], ["b", 40], ["c", 300]]);

  it("车全部派出，每站至少一辆", () => {
    const out = assignBuses(need, 6, 116, 1);
    expect(sum(out.values())).toBe(6);
    expect(Math.min(...out.values())).toBeGreaterThanOrEqual(1);
  });

  it("够了就停，多的留作后备", () => {
    expect(Object.fromEntries(assignBuses(need, 100, 116, 1))).toEqual({ a: 8, b: 1, c: 3 });
  });

  it("车不够保底时，先给人最多的站", () => {
    expect(Object.fromEntries(assignBuses(need, 1, 116, 1))).toEqual({ a: 1, b: 0, c: 0 });
  });

  it("还在等的人不会变成负数", () => {
    expect(stillWaiting(300, 60)).toBe(240);
    expect(stillWaiting(10, 50)).toBe(0);
  });

  it("晚到的巴士，到了才算运力", () => {
    const p = planFor("B", { buses: [{ count: 3, arrivesAt: 20 }] });
    expect(p.steps.slice(0, 4).map((s) => sum(s.buses.values()))).toEqual([0, 0, 3, 3]);
  });
});
