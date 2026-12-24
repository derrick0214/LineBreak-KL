import { describe, expect, it } from "vitest";
import { assignBuses, rollBacklog } from "../src/engine/dispatch";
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
    ...change,
  });
}

function planCase({ input: i }: Case) {
  return planFor(i.incident, {
    startMin: i.start_min,
    durationMin: i.minutes,
    buses: i.buses.map(([count, arrivesAt]) => ({ count, arrivesAt })),
    train: i.train ? { gates: i.train[0], everyMin: i.train[1], capacity: i.train[2] } : null,
    ...(i.city_share !== undefined && { cityShare: i.city_share }),
    ...(i.cycle_min !== undefined && { busCycleMin: i.cycle_min }),
  });
}

function expectClose(got: ReadonlyMap<string, number>, want: Numbers) {
  expect([...got.keys()].sort()).toEqual(Object.keys(want).sort());
  for (const [gate, n] of Object.entries(want)) expect(Math.abs(got.get(gate)! - n), gate).toBeLessThanOrEqual(1);
}

describe("跟 reference/expected_plan.json 一致", () => {
  it("答案里有 10 个情况", () => expect(Object.keys(answers)).toHaveLength(10));

  it.each(Object.entries(answers))("%s", (_, c) => {
    const p = planCase(c);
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

  it("还没到的巴士不算运力", () => {
    expect(rollBacklog([100, 100, 100], [0, 0, 60])).toEqual([100, 200, 240]);
    expect(rollBacklog([10, 0], [50, 50])).toEqual([0, 0]);
  });
});
