import { describe, expect, it } from "vitest";
import { nov26Peak } from "../src/story/nov26";
import { metresBetween, parseRoutes, seeded, trackStretches } from "../src/scene/geometry";
import { base, read, sum } from "./helpers";

const { net } = base;
const m = await nov26Peak(base, read);
const stretches = trackStretches(net, parseRoutes(await read("lines.geojson")));

describe("11 月 26 日 8 点至 9 点", () => {
  it("两个折返站的人柱最高", () => {
    const tallest = [...m.pillars].sort((a, b) => b.people - a.people).slice(0, 2);
    expect(tallest.map((p) => p.gate).sort()).toEqual(["KJ25", "KJ28"]);
    expect(tallest.every((p) => p.turnback)).toBe(true);
  });

  it("画面上的占比跟 docs/FINDINGS.md 一致", () => {
    expect(Math.round(m.entryShare * 100)).toBe(36);
    expect(Math.round(m.demandShare * 100)).toBe(68);
  });

  it("四根人柱加起来 = 全天接驳人数 × 那个小时的比例", () => {
    expect(sum(m.pillars.map((p) => p.people))).toBeCloseTo(50747 * base.hourShare[8]!, -1);
    for (const p of m.pillars) expect(p.byTrain + p.waiting).toBeCloseTo(p.people, 6);
  });

  it("断口上不画车上的人", () => {
    for (const key of m.closed) {
      const [a, b] = net.tracks.get(key)!;
      for (const way of [`${a}>${b}`, `${b}>${a}`]) {
        expect(m.aboard.has(way)).toBe(false);
        expect(m.usual.get(way)).toBeGreaterThan(0);
      }
    }
  });
});

describe("路线图", () => {
  it("每个站都贴在自己的路线上，差不超过 150 米", () => {
    for (const [key, [a, b]] of net.tracks) {
      const s = stretches.get(key)!;
      for (const [id, at] of [[a, s.from], [b, s.to]] as const) {
        const { lon, lat } = net.stations.get(id)!;
        expect(metresBetween(s.route.path.at(at), [lon, lat]), id).toBeLessThan(150);
      }
    }
  });

  it("同一个种子，每次的随机数一样", () => {
    const [a, b] = [seeded(26), seeded(26)];
    expect(Array.from({ length: 5 }, a)).toEqual(Array.from({ length: 5 }, b));
  });
});
