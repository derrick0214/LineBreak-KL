import { expect, it } from "vitest";
import { loadBase, loadTypicalTrips } from "../src/data/load";
import { splitTrips } from "../src/engine/network";
import { makePlan } from "../src/engine/plan";
import { assumedValues } from "../src/engine/scenarios";
import { limit, read } from "./helpers";

it("any segment can be worked out, in under 1 second", async () => {
  const trips = await loadTypicalTrips(read);
  const { net, hourShare, assumptions } = await loadBase(read); // A new network, so the first cut has nothing cached
  let slowest = 0;
  for (const pair of net.tracks.values()) {
    const start = performance.now();
    const closed = net.close([pair]);
    const { legs } = splitTrips(net, trips, closed, limit);
    const plan = makePlan(net, {
      legs, closed, hourShare, startMin: 420, durationMin: 180, train: null, countWaiting: true, trainTakesWaiting: true, shareWait: true,
      buses: [{ count: 12, arrivesAt: 0 }], ...assumedValues(assumptions, "B"),
    });
    slowest = Math.max(slowest, performance.now() - start);
    expect(Number.isFinite(plan.backlogAtEnd)).toBe(true);
    expect(plan.busesNeeded.min).toBeLessThanOrEqual(plan.busesNeeded.max);
  }
  console.log(`${net.tracks.size} segments, the slowest took ${slowest.toFixed(0)} ms`);
  expect(slowest).toBeLessThan(1000);
}, 60_000);
