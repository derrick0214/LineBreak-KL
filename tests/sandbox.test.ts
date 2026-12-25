import { describe, expect, it } from "vitest";
import { loadTypicalTrips } from "../src/data/load";
import { splitTrips } from "../src/engine/network";
import { loadSandbox } from "../src/story/incident";
import { qualityOf, warningsFor } from "../src/story/quality";
import { sectionFromSlug } from "../src/story/sandbox";
import { type LngLat, parseRoutes, RoutePath } from "../src/scene/geometry";
import { nearestTrack, segmentsOf } from "../src/scene/pick";
import { shortText } from "../src/ui/words";
import { base, read } from "./helpers";

const { net } = base;
const box = await loadSandbox(base, read, new Map([["PYL", "Putrajaya"], ["SA", "Shah Alam"]]));

describe("资料齐不齐，从资料算出来", () => {
  it("只有 Putrajaya 和 Shah Alam 线要警告，原因不同", () => {
    const warned = [...box.warnings].filter(([, w]) => w.length).map(([line]) => line);
    expect(warned.sort()).toEqual(["PYL", "SA"]);
    expect(box.warnings.get("PYL")!.join()).toContain("only about 21% of station pairs");
    expect(box.warnings.get("SA")!.join()).toContain("no trips to or from other lines");
  });

  it("不是写死的：拿掉别条线的资料，它也会警告", async () => {
    const trips = await loadTypicalTrips(read);
    const q = qualityOf(net, trips.filter((t, i) => !(t.from.startsWith("MR") && t.to.startsWith("MR")) || i % 4 === 0));
    expect(warningsFor("Monorail", q.get("MR")!)).toHaveLength(1);
  });

  it("资料不齐时，不能说够了或最多差几辆", async () => {
    const day = await box.cut(["PYL20", "PYL21"]);
    const { plan } = day.dispatch(day.defaults);
    expect(shortText(plan, day.trusted)).toBe("Not enough data to say");
    const none = day.dispatch({ ...day.defaults, trainEveryMin: null });
    expect(shortText(none.plan, day.trusted)).toMatch(/^Likely more than/);
  });
});

describe("点选", () => {
  // 简单的平面地图：1 格 = 10 米
  const project = ([lng, lat]: LngLat) => [(lng - 101.6) * 11_132, (3.1 - lat) * 11_132];

  it("点在每一段的正中间，都选得到那一段", async () => {
    const segments = segmentsOf(net, parseRoutes(await read("lines.geojson")));
    expect(segments).toHaveLength(net.tracks.size);
    let hits = 0;
    const missed: string[] = [];
    for (const { track, path } of segments) {
      const [x, y] = project(new RoutePath(path).at(new RoutePath(path).length / 2)) as [number, number];
      const found = nearestTrack(segments, project, x, y)!;
      // Ampang 和 Sri Petaling 共用的轨道会一起断，选到哪一条都对
      if (net.close([net.tracks.get(track)!]).has(found)) hits++;
      else missed.push(`${track} -> ${found}`);
    }
    expect(missed).toEqual([]);
    expect(hits).toBe(net.tracks.size);
  });

  it("离轨道太远就不算", async () => {
    const segments = segmentsOf(net, parseRoutes(await read("lines.geojson")));
    expect(nearestTrack(segments, project, 1e6, 1e6)).toBeNull();
  });
});

describe("自己点断", () => {
  it("公告写的一整段，跟真实断线同一段轨道、同一种算法", async () => {
    const day = await box.cut(["KJ25", "KJ26", "KJ27", "KJ28"]);
    expect([...day.closed].sort()).toEqual([...net.close([["KJ25", "KJ26"], ["KJ26", "KJ27"], ["KJ27", "KJ28"]])].sort());
    const want = splitTrips(net, await loadTypicalTrips(read), day.closed, 15).totals;
    expect(day.totals).toEqual(want);
    expect(day.peak(day.defaults).pillars.filter((p) => p.turnback).map((p) => p.gate)).toEqual(["KJ25", "KJ28"]);
    expect(day.shuttle).toMatchObject({ crosses: true });
  });

  it("没有接驳列车时，要的巴士更多", async () => {
    const day = await box.cut(["KJ14", "KJ15"]);
    const need = (trainEveryMin: number | null) => day.dispatch({ ...day.defaults, trainEveryMin }).plan.busesNeeded.max;
    expect(need(null)).toBeGreaterThan(need(12));
    expect(need(12)).toBeGreaterThan(need(6));
  });

  it("网址里的路段：对的打得开，乱写的当作没选", () => {
    expect(sectionFromSlug(net, "pick/KJ14-KJ15")).toEqual(["KJ14", "KJ15"]);
    expect(sectionFromSlug(net, "pick/KJ28-KJ25")).toEqual(["KJ25", "KJ26", "KJ27", "KJ28"]);
    for (const bad of ["pick", "pick/KJ14", "pick/KJ14-KJ14", "pick/KJ14-SP20", "pick/x-y", "2026-12-08"]) expect(sectionFromSlug(net, bad)).toBeNull();
  });
});
