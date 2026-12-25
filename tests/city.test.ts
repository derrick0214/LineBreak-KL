import { readFileSync } from "node:fs";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { expect, it } from "vitest";
import { overKl, sideBySide, timesReal } from "../src/scene/city";
import { viewportOf } from "../src/scene/camera";
import { metresBetween, parseRoutes } from "../src/scene/geometry";
import { base, read } from "./helpers";

const routes = parseRoutes(await read("lines.geojson"));
const tileOf = (lng: number, lat: number, z: number) => {
  const n = 2 ** z;
  return `${z}-${Math.floor(((lng + 180) / 360) * n)}-${Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n)}`;
};
const heights = (name: string) => {
  const layer = new VectorTile(new PbfReader(readFileSync(new URL(`../public/city/${name}.pbf`, import.meta.url)))).layers.building!;
  return Array.from({ length: layer.length }, (_, i) => Number(layer.feature(i).properties.h));
};

it("Ampang and Sri Petaling run beside each other on shared tracks, and stay where they are elsewhere", () => {
  const [ag, sp] = [routes.get("AG")!.path, routes.get("SP")!.path];
  const [left, right] = sideBySide(ag, sp)(36);
  const place = (gate: string) => base.net.stations.get(gate)!;
  // Plaza Rakyat is on the shared part
  const shared: [number, number] = [place("AG08").lon, place("AG08").lat];
  expect(metresBetween(left.at(left.locate(shared)), right.at(right.locate(shared)))).toBeGreaterThan(60);
  expect(metresBetween(left.at(left.locate(shared)), right.at(right.locate(shared)))).toBeLessThan(85);
  // Ampang and Putra Heights, where each line ends by itself, are not
  for (const [before, after, last] of [[ag, left, "AG18"], [sp, right, "SP31"]] as const) {
    const end = before.at(before.locate([place(last).lon, place(last).lat]));
    expect(metresBetween(after.at(after.locate(end)), end)).toBeLessThan(1);
  }
});

it("every station has buildings around it with believable heights, near and from afar", () => {
  for (const s of base.net.stations.values()) {
    for (const z of [12, 13, 14]) {
      const all = heights(tileOf(s.lon, s.lat, z));
      expect(all.length, `${s.id} at ${z}`).toBeGreaterThan(0);
      expect(Math.min(...all), s.id).toBeGreaterThan(0);
      expect(Math.max(...all), s.id).toBeLessThan(700);
    }
  }
  // The Petronas towers
  expect(Math.max(...heights(tileOf(101.7117, 3.1579, 14)))).toBeGreaterThan(400);
});

it("the opening view keeps the city centre clear of the text and the top bar, all the way round", () => {
  for (const size of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1024, height: 768 }]) {
    for (let turn = 0; turn < 360; turn += 30) {
      const view = viewportOf({ ...overKl(size), bearing: turn }, size);
      const [x, y] = view.project([101.7085, 3.1525]) as [number, number];
      expect(x > 0 && x < size.width && y > 70 && y < size.height - 150).toBe(true);
    }
  }
});

it("trains are drawn larger than real, and time runs faster by the same factor", () => {
  // The opening view, up close, and far away
  expect(timesReal(14.35)).toBeCloseTo(5, 0);
  expect(timesReal(17)).toBeCloseTo(2.9, 1);
  expect(timesReal(11)).toBeLessThan(9);
});
