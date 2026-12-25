import { describe, expect, it } from "vitest";
import { loadIncidentTrips } from "../src/data/load";
import { inEnglish } from "../src/story/english";
import { loadDay, REAL_TRIPS } from "../src/story/incident";
import { metresBetween, parseRoutes, seeded, trackStretches } from "../src/scene/geometry";
import { base, IDS, incident, KINDS, read, readAnswer, sum } from "./helpers";

const { net } = base;
const days = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await loadDay(base, read, id)] as const)));
const day = days.A!;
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

describe("四场断线", () => {
  it("当天真实的变化，跟 reference/fair_check.json 一致", async () => {
    const fair = await readAnswer<Record<string, Record<string, number>>>("fair_check.json");
    for (const id of IDS) for (const kind of KINDS) expect(Math.abs(100 * days[id]!.change![kind] - fair[id]![kind]!), `${id} ${kind}`).toBeLessThanOrEqual(0.1);
  });

  it("人柱放在对的站，折返站也对", () => {
    const at = (id: string) => days[id]!.peak(days[id]!.defaults).pillars;
    expect(at("B").filter((p) => p.turnback).map((p) => p.gate)).toEqual(["KJ20", "KJ25"]);
    expect(at("C").map((p) => p.gate)).toEqual(["KJ15", "KJ16"]);
    // 从 Putra Heights 来的列车停在 SP15，但人在 SP12 等接驳
    expect(at("D").filter((p) => p.turnback).map((p) => p.gate)).toEqual(["AG10", "AG14", "SP12"]);
  });

  it("5 月 28 日的接驳列车没有穿过断口，不能算它载人过去", () => {
    expect(days.D!.shuttle).toMatchObject({ crosses: false });
    for (const p of days.D!.peak(days.D!.defaults).pillars) expect(p.byTrain).toBe(0);
  });

  it("巴士数量找不到时说不知道，不当成知道是 0", () => {
    expect(incident("C").buses.count).toBeNull();
    expect(days.C!.knownBuses).toBeNull();
    expect([days.A!, days.B!, days.D!].map((d) => d.knownBuses)).toEqual([6, 6, 8]);
  });

  it("没有资料的线要标出来，也不画人", () => {
    expect([days.A!, days.B!].map((d) => d.missingLines)).toEqual([[], []]);
    for (const d of [days.C!, days.D!]) {
      expect(d.missingLines).toEqual(["SA"]);
      expect([...d.usual.keys(), ...d.aboard.keys()].filter((way) => way.startsWith("SA"))).toEqual([]);
    }
  });

  it("巴士去的站都在同一条线上", () => {
    for (const d of Object.values(days)) {
      for (const [gate, { line, to }] of d.mainStop) {
        for (const g of [gate, to]) expect(net.platformsAt(g).some((p) => net.stations.get(p)!.line === line)).toBe(true);
      }
    }
  });
});

describe("派车面板", () => {
  const people = (s = day.defaults) => day.dispatch(s).plan.backlogAtEnd;

  it("一开始用公告的 6 辆巴士和原本的假设", () => {
    expect(day.defaults).toEqual({
      buses: [{ count: 6, arrivesAt: 0 }], durationMin: 120, busCycleMin: 30, busSeats: 58, cityShare: 0.5, trainCapacity: 472, trainEveryMin: 12,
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

  it("最多人在等的那一刻，我们的方法不会输；最后剩几人，只在巴士很少时可能输一点", () => {
    // 派车时没有预计列车等一下会帮哪个站，所以巴士很少时不一定最好。docs/FINDINGS.md 有写。
    const worse: string[] = [];
    let behind = 0;
    for (const cityShare of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      for (const durationMin of [60, 120, 180]) {
        for (let count = 0; count <= 40; count++) {
          const [ours, ...others] = day.dispatch({ ...day.defaults, cityShare, durationMin, buses: [{ count, arrivesAt: 0 }] }).rivals;
          for (const r of others) {
            const lost = ours!.atEnd - r.atEnd;
            behind = Math.max(behind, lost);
            if (ours!.most > r.most + 1 || (lost > 1 && count > 4)) worse.push(`${cityShare} ${durationMin} ${count} ${r.name}`);
          }
        }
      }
    }
    expect(worse).toEqual([]);
    expect(behind).toBeLessThan(65);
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

it("data/ 里会显示的中文都有英文", () => {
  const shown = Object.values(days).flatMap((d) => [d.busNote, d.cycleNote, ...d.notices.flatMap((n) => [inEnglish(n.what), n.note ? inEnglish(n.note) : ""])]);
  expect(shown.filter((text) => /[\u4e00-\u9fff]/.test(text))).toEqual([]);
});
