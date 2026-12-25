import { describe, expect, it } from "vitest";
import { assignBuses, assignFairly, splitByWeight, stillWaiting } from "../src/engine/dispatch";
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
    slowest_station_min?: number | null;
    wait_shared?: boolean;
  };
}
const answers = await readAnswer<Record<string, Case>>("expected_plan.json");
const backlogAnswers = await readAnswer<Record<string, Case>>("expected_plan_backlog.json");
const fairAnswers = await readAnswer<Record<string, Case>>("expected_plan_fair.json");
const trainAnswers = await readAnswer<Record<string, Case>>("expected_plan_train.json");

/** The switches used on screen. The old methods are kept only to compare */
const NOW = { countWaiting: true, trainTakesWaiting: true, shareWait: true };
const BEFORE_SHARING = { ...NOW, shareWait: false };
const BEFORE_TRAIN = { countWaiting: true, trainTakesWaiting: false, shareWait: false };
const OLDEST = { countWaiting: false, trainTakesWaiting: false, shareWait: false };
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
    ...NOW,
    ...change,
  });
}

function planCase({ input: i }: Case, switches: typeof NOW) {
  return planFor(i.incident, {
    startMin: i.start_min,
    durationMin: i.minutes,
    buses: i.buses.map(([count, arrivesAt]) => ({ count, arrivesAt })),
    ...switches,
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
  { file: "expected_plan_fair.json", cases: fairAnswers, switches: NOW },
  { file: "expected_plan_train.json", cases: trainAnswers, switches: BEFORE_SHARING },
  { file: "expected_plan_backlog.json", cases: backlogAnswers, switches: BEFORE_TRAIN },
  { file: "expected_plan.json", cases: answers, switches: OLDEST },
])("matches reference/$file", ({ cases, switches }) => {
  it("The answers have 10 cases", () => expect(Object.keys(cases)).toHaveLength(10));

  it.each(Object.entries(cases))("%s", (_, c) => {
    const p = planCase(c, switches);
    const want = c.output;
    expect(Math.abs(p.needTotal - want.need_total)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.backlogAtEnd - want.left_at_end_total)).toBeLessThanOrEqual(1);
    expectClose(p.steps[0]!.need, want.first_step_need_per_hour);
    expectClose(p.steps.at(-1)!.backlog, want.left_at_end);
    expect(Object.fromEntries(p.steps[0]!.buses)).toEqual(want.first_step_buses);
    expect([p.busesNeeded.min, p.busesNeeded.max]).toEqual(want.buses_needed);
    expect([p.busesShort.min, p.busesShort.max]).toEqual(want.short);
    if (want.slowest_station_min !== undefined) expect(Math.abs(p.slowestStation - (want.slowest_station_min ?? Infinity))).toBeLessThanOrEqual(1);
  });
});

describe("no bus may be idle while people are waiting", () => {
  const idle = (p: ReturnType<typeof planFor>, buses: Case["input"]["buses"]) =>
    p.steps.map((s) => ({
      spare: buses.reduce((n, [count, at]) => n + (at <= s.at ? count : 0), 0) - sum(s.buses.values()),
      waiting: sum(s.backlog.values()),
    }));

  it.each(Object.entries(trainAnswers))("%s", (_, c) => {
    for (const s of idle(planCase(c, NOW), c.input.buses)) if (s.spare > 0) expect(s.waiting).toBeLessThan(1e-6);
  });

  it("holds for every number of buses and both directions", () => {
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

  it("the old method makes this mistake, so it is kept only to compare", () => {
    const c = answers["A_train_472"]!;
    expect(idle(planCase(c, OLDEST), c.input.buses).some((s) => s.spare > 0 && s.waiting > 100)).toBe(true);
  });
});

describe("no shuttle train may leave with empty seats while people are waiting", () => {
  /** one segment with one station each way can be worked out by hand */
  it("12 May matches the sum done by hand", () => {
    const daily = sum(splits.C!.split.legs.map((l) => l.count));
    for (const capacity of [472, 600, 976]) {
      let wait = 0;
      const byHand = Array.from({ length: 24 }, (_, i) => {
        const hour = Math.floor((1114 + i * 10) / 60) % 24;
        wait = Math.max(0, wait + ((daily / 2) * base.hourShare[hour]! - capacity * 10) / 6);
        return 2 * wait;
      });
      const p = planFor("C", { startMin: 1114, durationMin: 240, buses: [], train: incidentTrain(incident("C"), capacity) });
      p.steps.forEach((s, i) => expect(sum(s.backlog.values())).toBeCloseTo(byHand[i]!, 4));
    }
  });

  it("nobody appears or disappears, and no train is overloaded", () => {
    for (const id of ["A", "C"] as const) {
      for (const cityShare of [0.2, 0.5, 0.8]) {
        for (const count of [0, 6, 20]) {
          const train = incidentTrain(incident(id), 472)!;
          const p = planFor(id, { startMin: 480, durationMin: 240, cityShare, train, buses: [{ count, arrivesAt: 0 }] });
          const perBus = (base.assumptions.bus_single_seats.value * 10) / assumedValues(base.assumptions, id).busCycleMin;
          let before = new Map([...p.steps[0]!.need.keys()].map((g) => [g, 0]));
          for (const s of p.steps) {
            for (const [g, was] of before) {
              const here = was - s.caughtUp.get(g)! + s.need.get(g)! / 6;
              expect(s.caughtUp.get(g)!).toBeLessThanOrEqual(was + 1e-9);
              expect(s.backlog.get(g)!).toBeCloseTo(Math.max(0, here - s.buses.get(g)! * perBus), 6);
            }
            const carried = sum([...s.demand].map(([g, n]) => (n - s.need.get(g)!) / 6 + s.caughtUp.get(g)!));
            // Everyone rides at least one segment, so every segment full both ways is the upper limit
            expect(carried).toBeLessThanOrEqual(2 * (train.gates.length - 1) * ((train.capacity * 10) / train.everyMin) + 1e-6);
            before = s.backlog;
          }
        }
      }
    }
  });

  it("the old method makes this mistake, so it is kept only to compare", () => {
    const c = trainAnswers["C_train_472"]!;
    expect(planCase(c, BEFORE_TRAIN).backlogAtEnd).toBeGreaterThan(6000);
    expect(planCase(c, NOW).backlogAtEnd).toBeLessThan(1);
  });
});

describe("three ways to dispatch", () => {
  // docs/FINDINGS.md section 4: 8 December, 70-minute round trip, people per hour not carried
  it.each([[6, 1638, 1638, 1638], [18, 1251, 1165, 1041], [24, 1115, 1065, 743], [30, 1015, 966, 445], [36, 916, 866, 147]])(
    "%i buses match the table in FINDINGS",
    (buses, even, byEntries, ours) => {
      const { trips, split } = splits.B!;
      const share = sum(base.hourShare.slice(11, 14)) / 3;
      const need = new Map([...boardings(split.legs)].sort().map(([g, n]) => [g, n * share]));
      const entries = new Map([...need.keys()].map((g) => [g, sum(trips.filter((t) => t.from === g).map((t) => t.count))]));
      const perBus = (58 * 60) / 70;
      const left = (plan: Map<string, number>) => Math.round(sum([...need].map(([g, n]) => Math.max(0, n - plan.get(g)! * perBus))));
      expect(left(splitByWeight(new Map([...need.keys()].map((g) => [g, 1])), buses))).toBe(even);
      expect(left(splitByWeight(entries, buses))).toBe(byEntries);
      expect(left(assignFairly(need, buses, perBus, 1))).toBe(ours);
      expect(left(assignBuses(need, buses, perBus, 1))).toBe(ours);
    },
  );
});

describe("the dispatch plan", () => {
  it("the shuttle trains in incidents.json match the inputs of the reference answers", () => {
    for (const [name, id] of [["A_train_472", "A"], ["C_train_472", "C"]] as const) {
      const [gates, everyMin, capacity] = answers[name]!.input.train!;
      expect(incidentTrain(incident(id), capacity)).toEqual({ gates, everyMin, capacity });
    }
    expect(incidentTrain(incident("B"), 472)).toBeNull();
  });

  it("changing the direction share keeps the total", () => {
    const total = (cityShare: number) => sum(planFor("A", { cityShare }).steps[0]!.demand.values());
    expect(total(0.2)).toBeCloseTo(total(0.5), 6);
    expect(total(0.8)).toBeCloseTo(total(0.5), 6);
  });

  it("with trains, demand stays the same and need goes down", () => {
    const without = planFor("A").steps[0]!;
    const withTrain = planFor("A", { train: incidentTrain(incident("A"), 472) }).steps[0]!;
    expect(withTrain.demand).toEqual(without.demand);
    expect(sum(withTrain.need.values())).toBeLessThan(sum(without.need.values()));
  });

  it("bad input gives an error instead of a guess", () => {
    expect(() => planFor("B", { busCycleMin: 0 })).toThrow("busCycleMin");
    expect(() => planFor("B", { cityShare: 1.2 })).toThrow("cityShare");
    expect(() => planFor("B", { buses: [{ count: -1, arrivesAt: 0 }] })).toThrow("Bad number of buses");
    expect(() => planFor("B", { buses: [{ count: 3, arrivesAt: NaN }] })).toThrow("No arrival time");
  });
});

describe("sharing the wait", () => {
  const need = new Map([["a", 900], ["b", 40], ["c", 300]]);
  const shared = (buses: number) => Object.fromEntries(assignFairly(need, buses, 100, 1));

  it("matches the example worked out by hand", () => {
    expect(shared(3)).toEqual({ a: 1, b: 1, c: 1 }); // one each first
    expect(shared(5)).toEqual({ a: 3, b: 1, c: 1 });
    expect(shared(7)).toEqual({ a: 4, b: 1, c: 2 }); // 900 / 4 is less than 300 / 1
    expect(Object.fromEntries(assignBuses(need, 7, 100, 1))).toEqual({ a: 5, b: 1, c: 1 }); // the old rule keeps feeding a
    expect(shared(50)).toEqual({ a: 9, b: 1, c: 3 }); // enough is enough
    expect(shared(1)).toEqual({ a: 1, b: 0, c: 0 });
  });

  it("never leaves more people waiting than the old method, in any step, and the slowest station is never slower", () => {
    let faster = 0;
    let checked = 0;
    for (const id of IDS) {
      const train = id === "A" || id === "C" ? incidentTrain(incident(id), 472) : null;
      for (const cityShare of [0.2, 0.5, 0.8]) {
        for (const busCycleMin of [30, 45, 70]) {
          for (const count of [1, 2, 4, 6, 8, 10, 12, 15, 18, 22, 26, 30, 36, 42, 52, 60]) {
            const change = { startMin: 480, durationMin: 120, cityShare, busCycleMin, train, buses: [{ count, arrivesAt: 0 }] };
            const [now, old] = [planFor(id, change), planFor(id, { ...change, shareWait: false })];
            const where = `${id} ${cityShare} ${busCycleMin} ${count}`;
            now.steps.forEach((s, i) => expect(sum(s.backlog.values()), where).toBeLessThanOrEqual(sum(old.steps[i]!.backlog.values()) + 1));
            expect(now.slowestStation, where).toBeLessThanOrEqual(old.slowestStation + 1);
            if (now.slowestStation < old.slowestStation - 1) faster++;
            checked++;
          }
        }
      }
    }
    expect(faster).toBeGreaterThan(checked / 4);
  });
});

describe("assigning buses and the backlog", () => {
  const need = new Map([["a", 900], ["b", 40], ["c", 300]]);

  it("every bus is sent and each station gets at least one", () => {
    const out = assignBuses(need, 6, 116, 1);
    expect(sum(out.values())).toBe(6);
    expect(Math.min(...out.values())).toBeGreaterThanOrEqual(1);
  });

  it("stops when it is enough and keeps the rest in reserve", () => {
    expect(Object.fromEntries(assignBuses(need, 100, 116, 1))).toEqual({ a: 8, b: 1, c: 3 });
  });

  it("if there are too few for the minimum, the busiest stations come first", () => {
    expect(Object.fromEntries(assignBuses(need, 1, 116, 1))).toEqual({ a: 1, b: 0, c: 0 });
  });

  it("people waiting never go below zero", () => {
    expect(stillWaiting(300, 60)).toBe(240);
    expect(stillWaiting(10, 50)).toBe(0);
  });

  it("later buses add capacity only once they arrive", () => {
    const p = planFor("B", { buses: [{ count: 3, arrivesAt: 20 }] });
    expect(p.steps.slice(0, 4).map((s) => sum(s.buses.values()))).toEqual([0, 0, 3, 3]);
  });
});
