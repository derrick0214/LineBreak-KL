import { expect } from "vitest";
import { loadSandbox } from "../src/story/incident";
import { frameAt } from "../src/story/timeline";
import { base, read, sum } from "./helpers";

/** Cuts every segment once, split in two so that two test files run at the same time. */
export async function sweep(part: 0 | 1) {
  const box = await loadSandbox(base, read, new Map());
  const tracks = [...base.net.tracks.keys()].filter((_, i) => i % 2 === part);
  let slowest = 0;
  for (const track of tracks) {
    const start = performance.now();
    const day = await box.cut(base.net.tracks.get(track)!);
    const { pillars } = day.peak(day.defaults);
    const { plan } = day.dispatch(day.defaults);
    slowest = Math.max(slowest, performance.now() - start);

    const line = base.net.stations.get(base.net.tracks.get(track)![0])!.line;
    expect(day.trusted, track).toBe(line !== "PYL" && line !== "SA");
    expect(day.story.warnings.length > 0, track).toBe(!day.trusted);
    // Columns add up to the day's shuttle demand × the share of 8 am
    expect(sum(pillars.map((p) => p.people)), track).toBeCloseTo(day.totals.bridge * base.hourShare[8]!, 3);
    expect(plan.busesNeeded.min, track).toBeLessThanOrEqual(plan.busesNeeded.max);
    expect(Number.isFinite(day.story.bearing), track).toBe(true);
    expect(day.defaults.buses[0]!.count, track).toBe(plan.busesNeeded.min);
    expect(frameAt(1e9, day.chapters, [], 120).kind, track).toBe(day.chapters.at(-1)!.kind);
  }
  expect(slowest).toBeLessThan(1000);
}
