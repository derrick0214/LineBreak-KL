import { expect, it } from "vitest";
import { loadBase, loadTypicalTrips } from "../src/data/load";
import { splitTrips } from "../src/engine/network";
import { makePlan } from "../src/engine/plan";
import { assumedValues } from "../src/engine/scenarios";
import { limit, read } from "./helpers";

it("点断任何一段都算得出，而且少于 1 秒", async () => {
  const trips = await loadTypicalTrips(read);
  const { net, hourShare, assumptions } = await loadBase(read); // 新的路网，第一次点断没有缓存
  let slowest = 0;
  for (const pair of net.tracks.values()) {
    const start = performance.now();
    const closed = net.close([pair]);
    const { legs } = splitTrips(net, trips, closed, limit);
    const plan = makePlan(net, {
      legs, closed, hourShare, startMin: 420, durationMin: 180, train: null, countWaiting: true, trainTakesWaiting: true,
      buses: [{ count: 12, arrivesAt: 0 }], ...assumedValues(assumptions, "B"),
    });
    slowest = Math.max(slowest, performance.now() - start);
    expect(Number.isFinite(plan.backlogAtEnd)).toBe(true);
    expect(plan.busesNeeded.min).toBeLessThanOrEqual(plan.busesNeeded.max);
  }
  console.log(`${net.tracks.size} 段，最慢一次 ${slowest.toFixed(0)} 毫秒`);
  expect(slowest).toBeLessThan(1000);
}, 60_000);
