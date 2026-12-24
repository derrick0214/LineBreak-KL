import { describe, expect, it } from "vitest";
import { loadIncidentTrips } from "../src/data/load";
import { loadNov26, REAL_TRIPS } from "../src/story/nov26";
import { metresBetween, parseRoutes, seeded, trackStretches } from "../src/scene/geometry";
import { base, read, sum } from "./helpers";

const { net } = base;
const day = await loadNov26(base, read);
const m = { ...day, ...day.peak(day.defaults) };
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

describe("派车面板", () => {
  const people = (s = day.defaults) => day.dispatch(s).plan.backlogAtEnd;

  it("一开始用公告的 6 辆巴士和原本的假设", () => {
    expect(day.defaults).toEqual({
      buses: [{ count: 6, arrivesAt: 0 }], durationMin: 120, busCycleMin: 30, busSeats: 58, cityShare: 0.5, trainCapacity: 472,
    });
  });

  it("改任何一个数字，结果都会跟着变", () => {
    const busy = { ...day.defaults, cityShare: 0.8, durationMin: 60 };
    const start = people(busy);
    expect(people({ ...busy, buses: [{ count: 12, arrivesAt: 0 }] })).toBeLessThan(start);
    expect(people({ ...busy, buses: [...busy.buses, { count: 6, arrivesAt: 20 }] })).toBeLessThan(start);
    expect(people({ ...busy, busCycleMin: 60 })).toBeGreaterThan(start);
    expect(people({ ...busy, busSeats: 108 })).toBeLessThan(start);
    expect(people({ ...busy, trainCapacity: 976 })).toBeLessThan(start);
    expect(people({ ...busy, cityShare: 0.5 })).toBeLessThan(start);
  });

  it("我们的方法不会输给另外两种", () => {
    const worse: string[] = [];
    for (const cityShare of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      for (const durationMin of [60, 120, 180]) {
        for (let count = 0; count <= 40; count++) {
          const [ours, ...others] = day.dispatch({ ...day.defaults, cityShare, durationMin, buses: [{ count, arrivesAt: 0 }] }).rivals;
          for (const r of others) {
            if (ours!.most > r.most + 1 || ours!.atEnd > r.atEnd + 1) {
              worse.push(`${cityShare} ${durationMin} ${count} ${r.name} ${ours!.most.toFixed(0)}/${ours!.atEnd.toFixed(0)} vs ${r.most.toFixed(0)}/${r.atEnd.toFixed(0)}`);
            }
          }
        }
      }
    }
    expect(worse).toEqual([]);
  });

  it("当天真实的趟数，跟 data/ 重算的一样", async () => {
    const trips = await loadIncidentTrips(read, "A");
    const number = (gate: string) => (gate.startsWith("KJ") ? Number(gate.slice(2)) : NaN);
    const used = trips.filter((t) => {
      const [low, high] = [number(t.from), number(t.to)].sort((a, b) => a - b) as [number, number];
      return Math.max(low, 25) < Math.min(high, 28);
    });
    expect(sum(used.map((t) => t.actual))).toBe(REAL_TRIPS.actual);
  });
});
