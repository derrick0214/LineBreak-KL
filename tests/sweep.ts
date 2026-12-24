import { expect } from "vitest";
import { loadSandbox } from "../src/story/incident";
import { frameAt } from "../src/story/timeline";
import { base, read, sum } from "./helpers";

/** 把每一段都点断一次。分两份，两个测试档同时跑。 */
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
    // 人柱加起来 = 全天要接驳的人 × 8 点的比例
    expect(sum(pillars.map((p) => p.people)), track).toBeCloseTo(day.totals.bridge * base.hourShare[8]!, 3);
    expect(plan.busesNeeded.min, track).toBeLessThanOrEqual(plan.busesNeeded.max);
    const { camera, metresPerPerson } = day.story;
    for (const x of [...camera.center, camera.zoom, camera.bearing, metresPerPerson]) expect(Number.isFinite(x), track).toBe(true);
    expect(frameAt(1e9, day.chapters, [], 120).kind, track).toBe(day.chapters.at(-1)!.kind);
  }
  expect(slowest).toBeLessThan(1000);
}
