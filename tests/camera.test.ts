import { describe, expect, it } from "vitest";
import { between, CITY_LOOK, fitCamera, LOW_PITCH, NATION_LOOK, PENINSULA_TIPS, type Size, viewportOf } from "../src/scene/camera";
import { parseRoutes } from "../src/scene/geometry";
import { stageOf } from "../src/scene/stage";
import { type Day, loadDay, loadSandbox } from "../src/story/incident";
import { openingOf } from "../src/story/timeline";
import { replaySafe, talkSafe } from "../src/ui/safe";
import { base, IDS, read } from "./helpers";

const routes = parseRoutes(await read("lines.geojson"));
const days = await Promise.all(IDS.map((id) => loadDay(base, read, id)));
const box = await loadSandbox(base, read, new Map());
const cuts = await Promise.all([...base.net.tracks.values()].filter((_, i) => i % 13 === 0).map((pair) => box.cut(pair)));
const SIZES: Size[] = [{ width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 820, height: 1180 }, { width: 390, height: 844 }];

function outside(day: Day, size: Size, open: 0 | 1, safe: typeof replaySafe): number {
  const { points } = stageOf(base.net, routes, day);
  const room = safe(size, open);
  const view = viewportOf(fitCamera(points, { pitch: LOW_PITCH, bearing: day.story.bearing }, size, room), size);
  return Math.max(...points.map((p) => {
    const [x, y] = view.project(p) as [number, number];
    return Math.max(room.left - x, x - (size.width - room.right), room.top - y, y - (size.height - room.bottom));
  }));
}

describe("镜头", () => {
  it.each(SIZES)("$width x $height：断口和每根柱子都在文字和面板以外", (size) => {
    for (const day of [...days, ...cuts]) {
      for (const open of [0, 1] as const) expect(outside(day, size, open, replaySafe), `${day.key} ${open}`).toBeLessThan(4);
    }
    for (const day of days.slice(0, 2)) for (const open of [0, 1] as const) if (size.width > size.height) expect(outside(day, size, open, talkSafe), `演讲 ${day.key}`).toBeLessThan(4);
  });

  it("柱子有高度，也不会高得离谱", () => {
    for (const day of days) {
      const top = Math.max(...stageOf(base.net, routes, day).points.map((p) => p[2]));
      expect(top).toBeGreaterThan(500);
      expect(top).toBeLessThan(5000);
    }
  });
});

it("打开时停在有放人的那一章，没有就停在最后", () => {
  const kindAt = (d: Day) => d.chapters.findLast((c) => openingOf(d.chapters) >= c.start)!.kind;
  expect(days.map(kindAt)).toEqual(["setdown", "dispatch", "setdown", "setdown"]);
});

it("俯冲时，断口一直留在画面里", () => {
  const size = { width: 1440, height: 900 };
  const cities = [...base.net.stations.values()].map((s): [number, number, number] => [s.lon, s.lat, 0]);
  for (const day of days) {
    const { points } = stageOf(base.net, routes, day);
    const middle = points.reduce((a, p) => [a[0]! + p[0] / points.length, a[1]! + p[1] / points.length], [0, 0]) as [number, number];
    const far = fitCamera(cities, CITY_LOOK, size, replaySafe(size, 1));
    const near = fitCamera(points, { pitch: LOW_PITCH, bearing: day.story.bearing }, size, replaySafe(size, 1));
    for (let f = 0; f <= 1; f += 0.05) {
      const [x, y] = viewportOf(between(far, near, f), size).project(middle) as [number, number];
      expect(x > 0 && x < size.width - 352 && y > 0 && y < size.height, `${day.id} ${f.toFixed(2)} ${x.toFixed(0)},${y.toFixed(0)}`).toBe(true);
    }
  }
});

it("从整个半岛飞进来时，KL 一直留在画面里，半岛一开始看得完整", () => {
  const cities = [...base.net.stations.values()].map((s): [number, number, number] => [s.lon, s.lat, 0]);
  const sentral = base.net.stations.get("KJ15")!;
  for (const size of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    const nation = fitCamera(PENINSULA_TIPS, NATION_LOOK, size, replaySafe(size, 0));
    const city = fitCamera(cities, CITY_LOOK, size, replaySafe(size, 0));
    const inside = ([x, y]: number[]) => x! > 0 && x! < size.width && y! > 0 && y! < size.height;
    for (const tip of PENINSULA_TIPS) expect(inside(viewportOf(nation, size).project(tip)), `${size.width} ${tip}`).toBe(true);
    for (let f = 0; f <= 1; f += 0.05) expect(inside(viewportOf(between(nation, city, f), size).project([sentral.lon, sentral.lat])), `${size.width} ${f.toFixed(2)}`).toBe(true);
  }
});
