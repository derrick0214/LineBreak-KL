import { describe, expect, it } from "vitest";
import { loadTypicalTrips, parseCsv } from "../src/data/load";
import { boardings, type Pair, splitTrips } from "../src/engine/network";
import { incidentClosure } from "../src/engine/scenarios";
import { base, IDS, incident, KINDS, limit, read, readAnswer, splitIncident, sum } from "./helpers";

const { net } = base;
const typical = await loadTypicalTrips(read);
const cut = (...pairs: Pair[]) => splitTrips(net, typical, net.close(pairs), limit);

interface Answer {
  normal_trips: Record<string, number>;
  actual_change_percent: Record<string, number>;
  board_share_percent: Record<string, number>;
}
const answers = await readAnswer<Record<string, Answer>>("expected.json");

describe("跟 reference/expected.json 一致", () => {
  it.each(IDS)("断线 %s", async (id) => {
    const { trips, split } = await splitIncident(id);
    const want = answers[id]!;
    const board = boardings(split.legs);
    for (const kind of KINDS) {
      expect(Math.abs(split.totals[kind] - want.normal_trips[kind]!)).toBeLessThanOrEqual(1);
      const real = trips.filter((t, i) => split.kinds[i] === kind && !t.estimated);
      const usual = sum(real.map((t) => t.count));
      const change = (100 * (sum(real.map((t) => t.actual)) - usual)) / usual;
      expect(Math.abs(change - want.actual_change_percent[kind]!)).toBeLessThanOrEqual(0.1);
    }
    expect([...board.keys()].sort()).toEqual(Object.keys(want.board_share_percent).sort());
    for (const [gate, share] of Object.entries(want.board_share_percent)) {
      expect(Math.abs((100 * board.get(gate)!) / sum(board.values()) - share)).toBeLessThanOrEqual(0.1);
    }
  });
});

describe("路网", () => {
  it("每个月台都到得了", () => {
    expect(net.tree("KJ01").minutes.size).toBe(net.stations.size);
  });

  it("共用的轨道两条线一起断", () => {
    expect(net.close([["AG05", "AG06"]]).size).toBe(2);
    expect(net.close([["AG12", "AG13"]]).size).toBe(1);
    expect(net.close([["SP12", "SP13"]]).size).toBe(1);
  });

  it("没有的轨道会报错", () => {
    expect(() => net.close([["KJ01", "KJ05"]])).toThrow("没有轨道");
  });

  it("没断线就没影响", () => {
    const s = cut();
    expect(new Set(s.kinds)).toEqual(new Set(["ok"]));
    expect(s.legs).toEqual([]);
  });

  it("Gombak 只有一条路，没得转线", () => {
    const s = cut(["KJ01", "KJ02"]);
    expect(s.totals.reroute).toBe(0);
    expect(s.legs.map((l) => `${l.from}>${l.to}`).sort()).toEqual(["KJ01>KJ02", "KJ02>KJ01"]);
  });

  it("市中心可以改搭其他线", () => {
    expect(cut(["KJ14", "KJ15"]).totals.reroute).toBeGreaterThan(0);
  });

  it("搭列车来的人算在折返站，不算在进站的地方", () => {
    const s = splitTrips(net, [{ from: "KJ10", to: "KJ27", count: 100 }], incidentClosure(net, incident("A")), limit);
    expect(s.legs).toEqual([{ from: "KJ25", to: "KJ27", count: 100 }]);
  });

  it("可以忍受多花越久，要接驳的人越少", () => {
    const closed = incidentClosure(net, incident("D"));
    const people = [0, 10, 15, 30].map((m) => splitTrips(net, typical, closed, m).totals.bridge);
    expect(people).toEqual([...people].sort((a, b) => b - a));
  });
});

describe("读 CSV", () => {
  it("少一栏或多一格都报错", () => {
    expect(() => parseCsv("a,b\n1,2", ["c"])).toThrow("少了 c");
    expect(() => parseCsv("a,b\n1,2,3", ["a"])).toThrow("第 2 行");
  });
});
