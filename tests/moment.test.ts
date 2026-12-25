import { describe, expect, it } from "vitest";
import { loadIncidentTrips } from "../src/data/load";
import { loadDay, REAL_TRIPS } from "../src/story/incident";
import { metresBetween, parseRoutes, seeded, trackStretches } from "../src/scene/geometry";
import { base, IDS, incident, KINDS, read, readAnswer, sum } from "./helpers";

const { net } = base;
const days = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await loadDay(base, read, id)] as const)));
const day = days.A!;
const m = { ...day, ...day.peak(day.defaults) };
const stretches = trackStretches(net, parseRoutes(await read("lines.geojson")));

describe("26 November, 8 am to 9 am", () => {
  it("the columns at the two turn-back stations are the tallest", () => {
    const tallest = [...m.pillars].sort((a, b) => b.people - a.people).slice(0, 2);
    expect(tallest.map((p) => p.gate).sort()).toEqual(["KJ25", "KJ28"]);
    expect(tallest.every((p) => p.turnback)).toBe(true);
  });

  it("the shares on screen match docs/FINDINGS.md", () => {
    expect(Math.round(m.entryShare * 100)).toBe(36);
    expect(Math.round(m.demandShare * 100)).toBe(68);
  });

  it("the four columns add up to the day's shuttle demand × that hour's share", () => {
    expect(sum(m.pillars.map((p) => p.people))).toBeCloseTo(50747 * base.hourShare[8]!, -1);
    for (const p of m.pillars) expect(p.byTrain + p.waiting).toBeCloseTo(p.people, 6);
  });

  it("nobody is drawn in a train on the break", () => {
    for (const key of m.closed) {
      const [a, b] = net.tracks.get(key)!;
      for (const way of [`${a}>${b}`, `${b}>${a}`]) {
        expect(m.aboard.has(way)).toBe(false);
        expect(m.usual.get(way)).toBeGreaterThan(0);
      }
    }
  });
});

describe("route map", () => {
  it("every station sits on its own route, within 150 metres", () => {
    for (const [key, [a, b]] of net.tracks) {
      const s = stretches.get(key)!;
      for (const [id, at] of [[a, s.from], [b, s.to]] as const) {
        const { lon, lat } = net.stations.get(id)!;
        expect(metresBetween(s.route.path.at(at), [lon, lat]), id).toBeLessThan(150);
      }
    }
  });

  it("the same seed gives the same random numbers every time", () => {
    const [a, b] = [seeded(26), seeded(26)];
    expect(Array.from({ length: 5 }, a)).toEqual(Array.from({ length: 5 }, b));
  });
});

describe("four disruptions", () => {
  it("the real change that day matches reference/fair_check.json", async () => {
    const fair = await readAnswer<Record<string, Record<string, number>>>("fair_check.json");
    for (const id of IDS) for (const kind of KINDS) expect(Math.abs(100 * days[id]!.change![kind] - fair[id]![kind]!), `${id} ${kind}`).toBeLessThanOrEqual(0.1);
  });

  it("columns stand at the right stations, and so do the turn-back stations", () => {
    const at = (id: string) => days[id]!.peak(days[id]!.defaults).pillars;
    expect(at("B").filter((p) => p.turnback).map((p) => p.gate)).toEqual(["KJ20", "KJ25"]);
    expect(at("C").map((p) => p.gate)).toEqual(["KJ15", "KJ16"]);
    // Trains from Putra Heights stop at SP15, but people wait for a shuttle at SP12
    expect(at("D").filter((p) => p.turnback).map((p) => p.gate)).toEqual(["AG10", "AG14", "SP12"]);
  });

  it("The shuttle train on 28 May did not cross the break, so it must not count as carrying people over", () => {
    expect(days.D!.shuttle).toMatchObject({ crosses: false });
    for (const p of days.D!.peak(days.D!.defaults).pillars) expect(p.byTrain).toBe(0);
  });

  it("if the number of buses was not found, say unknown and do not pretend it is 0", () => {
    expect(incident("C").buses.count).toBeNull();
    expect(days.C!.knownBuses).toBeNull();
    expect([days.A!, days.B!, days.D!].map((d) => d.knownBuses)).toEqual([6, 6, 8]);
  });

  it("lines without data are marked, and nobody is drawn on them", () => {
    expect([days.A!, days.B!].map((d) => d.missingLines)).toEqual([[], []]);
    for (const d of [days.C!, days.D!]) {
      expect(d.missingLines).toEqual(["SA"]);
      expect([...d.usual.keys(), ...d.aboard.keys()].filter((way) => way.startsWith("SA"))).toEqual([]);
    }
  });

  it("buses only drive to stations on the same line", () => {
    for (const d of Object.values(days)) {
      for (const [gate, { line, to }] of d.mainStop) {
        for (const g of [gate, to]) expect(net.platformsAt(g).some((p) => net.stations.get(p)!.line === line)).toBe(true);
      }
    }
  });
});

describe("dispatch panel", () => {
  const people = (s = day.defaults) => day.dispatch(s).plan.backlogAtEnd;

  it("starts with the 6 buses in the notice and the original assumptions", () => {
    expect(day.defaults).toEqual({
      buses: [{ count: 6, arrivesAt: 0 }], durationMin: 120, busCycleMin: 30, busSeats: 58, cityShare: 0.5, trainCapacity: 472, trainEveryMin: 12,
    });
  });

  it("changing any number changes the result", () => {
    const busy = { ...day.defaults, cityShare: 0.8, durationMin: 60 };
    const start = people(busy);
    expect(people({ ...busy, buses: [{ count: 12, arrivesAt: 0 }] })).toBeLessThan(start);
    expect(people({ ...busy, buses: [...busy.buses, { count: 6, arrivesAt: 20 }] })).toBeLessThan(start);
    expect(people({ ...busy, busCycleMin: 60 })).toBeGreaterThan(start);
    expect(people({ ...busy, busSeats: 108 })).toBeLessThan(start);
    expect(people({ ...busy, trainCapacity: 976 })).toBeLessThan(start);
    expect(people({ ...busy, cityShare: 0.5 })).toBeLessThan(start);
  });

  it("our method never loses at the peak. People left at the end may be slightly worse, only with very few buses", () => {
    // The plan does not foresee which station the trains will help next, so with very few buses it is not always best. See docs/FINDINGS.md.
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

  it("the real trips that day match a recount of data/", async () => {
    const trips = await loadIncidentTrips(read, "A");
    const number = (gate: string) => (gate.startsWith("KJ") ? Number(gate.slice(2)) : NaN);
    const used = trips.filter((t) => {
      const [low, high] = [number(t.from), number(t.to)].sort((a, b) => a - b) as [number, number];
      return Math.max(low, 25) < Math.min(high, 28);
    });
    expect(sum(used.map((t) => t.actual))).toBe(REAL_TRIPS.actual);
  });
});

it("more buses gives the same numbers as changing the buses, and never more people waiting", () => {
  for (const day of Object.values(days)) {
    let last = Infinity;
    for (const extra of [0, 10, 20, 30]) {
      const more = day.withMore(day.defaults, extra);
      const { rivals } = day.dispatch({ ...day.defaults, buses: [{ count: day.defaults.buses[0]!.count + extra, arrivesAt: 0 }] });
      expect(more).toEqual({ most: rivals[0]!.most, atEnd: rivals[0]!.atEnd, slowest: rivals[0]!.slowest });
      expect(more.atEnd).toBeLessThanOrEqual(last + 1e-6);
      last = more.atEnd;
    }
  }
});

it("everything shown from data/ is in English", () => {
  const shown = Object.values(days).flatMap((d) => [d.busNote, d.cycleNote, ...d.notices.flatMap((n) => [n.what, n.note ?? ""])]);
  expect(shown.filter((text) => /[\u4e00-\u9fff]/.test(text))).toEqual([]);
});
