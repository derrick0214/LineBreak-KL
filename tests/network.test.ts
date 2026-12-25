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

describe("matches reference/expected.json", () => {
  it.each(IDS)("disruption %s", async (id) => {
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

describe("network", () => {
  it("every platform can be reached", () => {
    expect(net.tree("KJ01").minutes.size).toBe(net.stations.size);
  });

  it("shared tracks are cut for both lines", () => {
    expect(net.close([["AG05", "AG06"]]).size).toBe(2);
    expect(net.close([["AG12", "AG13"]]).size).toBe(1);
    expect(net.close([["SP12", "SP13"]]).size).toBe(1);
  });

  it("a track that does not exist gives an error", () => {
    expect(() => net.close([["KJ01", "KJ05"]])).toThrow("No track between");
  });

  it("nothing is affected without a cut", () => {
    const s = cut();
    expect(new Set(s.kinds)).toEqual(new Set(["ok"]));
    expect(s.legs).toEqual([]);
  });

  it("Gombak has only one way out, so nobody can switch", () => {
    const s = cut(["KJ01", "KJ02"]);
    expect(s.totals.reroute).toBe(0);
    expect(s.legs.map((l) => `${l.from}>${l.to}`).sort()).toEqual(["KJ01>KJ02", "KJ02>KJ01"]);
  });

  it("downtown people can take another line", () => {
    expect(cut(["KJ14", "KJ15"]).totals.reroute).toBeGreaterThan(0);
  });

  it("people arriving by train count at the turn-back station, not where they entered", () => {
    const s = splitTrips(net, [{ from: "KJ10", to: "KJ27", count: 100 }], incidentClosure(net, incident("A")), limit);
    expect(s.legs).toEqual([{ from: "KJ25", to: "KJ27", count: 100 }]);
  });

  it("the more extra time is accepted, the fewer people need a shuttle", () => {
    const closed = incidentClosure(net, incident("D"));
    const people = [0, 10, 15, 30].map((m) => splitTrips(net, typical, closed, m).totals.bridge);
    expect(people).toEqual([...people].sort((a, b) => b - a));
  });
});

describe("reading CSV", () => {
  it("a missing column or an extra cell gives an error", () => {
    expect(() => parseCsv("a,b\n1,2", ["c"])).toThrow("missing the column c");
    expect(() => parseCsv("a,b\n1,2,3", ["a"])).toThrow("CSV line 2");
  });
});
