import { expect, it } from "vitest";
import { metresBetween, parseRoutes, RoutePath, trackStretches } from "../src/scene/geometry";
import { busBody, busesOn } from "../src/scene/buses";
import { lrt, type Train } from "../src/scene/lrt";
import { runMinutes, shuttleRuns } from "../src/scene/trains";
import { base, read } from "./helpers";

const path = new RoutePath([[101.6, 3.1], [101.62, 3.1], [101.63, 3.11]]);
const train: Train = { path, from: 200, length: 660, way: 1, away: 0 };
const all = (t: Train) => lrt(t, [200, 0, 0], 1).flatMap((b) => b.outline);

it("trains follow the track at the right length and never stray far from it", () => {
  const off = all(train).map(([lng, lat]) => metresBetween([lng, lat], path.at(path.locate([lng, lat]))));
  expect(Math.max(...off)).toBeLessThan(75);
  const along = all(train).map(([lng, lat]) => path.locate([lng, lat]));
  expect(Math.min(...along)).toBeGreaterThan(195);
  expect(Math.max(...along)).toBeLessThan(865);
});

it("trains in opposite directions keep to their own side and never overlap", () => {
  const north = (t: Train) => all(t).map(([, lat]) => lat - 3.1);
  expect(Math.min(...north(train))).toBeGreaterThan(0);
  expect(Math.max(...north({ ...train, way: -1 }))).toBeLessThan(0);
});

it("distant trains are drawn more simply", () => {
  expect(lrt({ ...train, away: 20_000 }, [200, 0, 0], 1).length).toBeLessThan(lrt(train, [200, 0, 0], 1).length / 3);
});

it("buses face the way they drive and turn round for the way back", () => {
  const straight = new RoutePath([[101.6, 3.1], [101.63, 3.1]]);
  const [go] = busesOn(straight, 0, straight.length, 1, 10, 60, 0, 1);
  const [back] = busesOn(straight, 0, straight.length, 1, 40, 60, 0, 1);
  expect(go).toMatchObject({ full: true });
  expect(back).toMatchObject({ full: false });
  expect(go!.facing[0]).toBeCloseTo(1);
  expect(back!.facing[0]).toBeCloseTo(-1);
  expect(busBody(go!, 1).length).toBeGreaterThan(10);
});

it("every segment can show its shuttle train, and interchanges never use another line's platform", async () => {
  const { net } = base;
  const stretches = trackStretches(net, parseRoutes(await read("lines.geojson")));
  for (const [key, [a, b]] of net.tracks) {
    const line = net.stations.get(a)!.line;
    const [there, back] = shuttleRuns(net, stretches, [net.gateOf(a), net.gateOf(b)], [line]);
    expect(runMinutes(there!), key).toBeCloseTo(net.trackMinutes.get(key)!);
    expect(back!.metres, key).toEqual([...there!.metres].reverse());
  }
  // Kwasa Damansara lists its Kajang line platform first, which used to give a black screen
  expect(shuttleRuns(net, stretches, ["KG04", "PYL03"], ["PYL"])).toHaveLength(2);
  expect(shuttleRuns(net, stretches, ["KG04", "PYL03"], ["KJ"])).toEqual([]);
});
