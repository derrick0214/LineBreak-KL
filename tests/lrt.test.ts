import { expect, it } from "vitest";
import { metresBetween, parseRoutes, RoutePath, trackStretches } from "../src/scene/geometry";
import { busBody, busesOn } from "../src/scene/buses";
import { lrt, type Train } from "../src/scene/lrt";
import { runMinutes, shuttleRuns } from "../src/scene/trains";
import { base, read } from "./helpers";

const path = new RoutePath([[101.6, 3.1], [101.62, 3.1], [101.63, 3.11]]);
const train: Train = { path, from: 200, length: 660, way: 1, away: 0 };
const all = (t: Train) => lrt(t, [200, 0, 0], 1).flatMap((b) => b.outline);

it("列车沿着轨道，长度对，不会离轨道太远", () => {
  const off = all(train).map(([lng, lat]) => metresBetween([lng, lat], path.at(path.locate([lng, lat]))));
  expect(Math.max(...off)).toBeLessThan(75);
  const along = all(train).map(([lng, lat]) => path.locate([lng, lat]));
  expect(Math.min(...along)).toBeGreaterThan(195);
  expect(Math.max(...along)).toBeLessThan(865);
});

it("两个方向的列车各走一边，不会叠在一起", () => {
  const north = (t: Train) => all(t).map(([, lat]) => lat - 3.1);
  expect(Math.min(...north(train))).toBeGreaterThan(0);
  expect(Math.max(...north({ ...train, way: -1 }))).toBeLessThan(0);
});

it("远的列车画得比较简单", () => {
  expect(lrt({ ...train, away: 20_000 }, [200, 0, 0], 1).length).toBeLessThan(lrt(train, [200, 0, 0], 1).length / 3);
});

it("巴士的车头朝着开的方向，回程会掉头", () => {
  const straight = new RoutePath([[101.6, 3.1], [101.63, 3.1]]);
  const [go] = busesOn(straight, 0, straight.length, 1, 10, 60, 0, 1);
  const [back] = busesOn(straight, 0, straight.length, 1, 40, 60, 0, 1);
  expect(go).toMatchObject({ full: true });
  expect(back).toMatchObject({ full: false });
  expect(go!.facing[0]).toBeCloseTo(1);
  expect(back!.facing[0]).toBeCloseTo(-1);
  expect(busBody(go!, 1).length).toBeGreaterThan(10);
});

it("每一段都画得出接驳列车，换乘站也不会拿错别条线的月台", async () => {
  const { net } = base;
  const stretches = trackStretches(net, parseRoutes(await read("lines.geojson")));
  for (const [key, [a, b]] of net.tracks) {
    const line = net.stations.get(a)!.line;
    const [there, back] = shuttleRuns(net, stretches, [net.gateOf(a), net.gateOf(b)], [line]);
    expect(runMinutes(there!), key).toBeCloseTo(net.trackMinutes.get(key)!);
    expect(back!.metres, key).toEqual([...there!.metres].reverse());
  }
  // 换乘站 Kwasa Damansara 先列的是 Kajang 线的月台，以前会黑屏
  expect(shuttleRuns(net, stretches, ["KG04", "PYL03"], ["PYL"])).toHaveLength(2);
  expect(shuttleRuns(net, stretches, ["KG04", "PYL03"], ["KJ"])).toEqual([]);
});
