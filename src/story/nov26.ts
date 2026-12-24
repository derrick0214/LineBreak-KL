/** 11 月 26 日：Lembah Subang 至 Subang Jaya 断电。算一次路网，之后改假设值只重算派车。 */
import { type BaseData, loadHeadway, loadIncidentTrips, type Read } from "../data/load";
import { type Assign, splitByWeight } from "../engine/dispatch";
import { type Closure, splitTrips } from "../engine/network";
import { type BusBatch, makePlan, type Plan } from "../engine/plan";
import { assumedValues, incidentClosure, incidentTrain } from "../engine/scenarios";
import { entryShare, peopleOnTracks, type Pillar, pillarsAt } from "./moment";

/** 重播和派车都从早上 8 点开始：被放下来的人最多的一小时 */
export const START_HOUR = 8;

/** docs/FINDINGS.md 第 2 节。只算在 Kelana Jaya 线进站、又在同线出站的人。 */
export const REAL_TRIPS = { usual: 41_700, actual: 33_091 };

/** 调度员可以在面板上改的东西 */
export interface Settings {
  /** 第一批是现在手上的，后面是晚到的 */
  buses: BusBatch[];
  durationMin: number;
  busCycleMin: number;
  busSeats: number;
  cityShare: number;
  trainCapacity: number;
}

export interface Peak {
  pillars: Pillar[];
  /** 两个折返站占接驳需求的几成 */
  demandShare: number;
}

export interface Rival {
  name: string;
  /** 最多的时候有几人在等 */
  most: number;
  /** 时间到了还有几人在等 */
  atEnd: number;
}

export interface Dispatch {
  plan: Plan;
  /** 第一个是我们的方法 */
  rivals: Rival[];
}

export interface Nov26 {
  closed: Closure;
  /** 平常这一刻，车上的人 */
  usual: Map<string, number>;
  /** 断线后，车上的人。用原本的假设算，改面板不会重算。 */
  aboard: Map<string, number>;
  /** 平常几分钟一班车。当天实际的班次不知道。 */
  headwayMin: number;
  trainEveryMin: number;
  hourShare: readonly number[];
  /** 两个折返站占 4 个站进站人数的几成 */
  entryShare: number;
  /** 每个站的人主要要去断口里的哪一站 */
  mainStop: Map<string, string>;
  defaults: Settings;
  limits: { busCycleMin: Limit; cityShare: Limit; trainCapacity: Limit; busSeats: Limit };
  /** 巴士来回时间的根据 */
  cycleNote: string;
  peak: (s: Settings) => Peak;
  dispatch: (s: Settings) => Dispatch;
}

type Limit = readonly [min: number, max: number];

export async function loadNov26({ net, hourShare, incidents, assumptions }: BaseData, read: Read): Promise<Nov26> {
  const incident = incidents.find((i) => i.id === "A");
  if (!incident?.shuttle_train || incident.buses.count === null) throw new Error("11 月 26 日的资料不齐");
  const [trips, headwayMin] = await Promise.all([loadIncidentTrips(read, "A"), loadHeadway(read, "KJ", START_HOUR)]);
  const closed = incidentClosure(net, incident);
  const limit = assumptions.reroute_limit_min.value;
  const split = splitTrips(net, trips, closed, limit);
  const turnbacks = Object.values(incident.turnback);
  const assumed = assumedValues(assumptions, "A");
  const defaults: Settings = {
    buses: [{ count: incident.buses.count, arrivesAt: 0 }],
    durationMin: 120,
    busCycleMin: assumed.busCycleMin,
    busSeats: assumed.busSeats,
    cityShare: assumed.cityShare,
    trainCapacity: assumptions.train_capacity_range.value[0], // 车型不明，用最小的
  };

  const planWith = (s: Settings, assign?: Assign): Plan =>
    makePlan(net, {
      legs: split.legs, closed, hourShare, startMin: START_HOUR * 60, durationMin: s.durationMin,
      buses: s.buses, train: incidentTrain(incident, s.trainCapacity),
      busSeats: s.busSeats, busCycleMin: s.busCycleMin, cityShare: s.cityShare,
      stepMin: assumed.stepMin, minBusPerStation: assumed.minBusPerStation, countWaiting: true,
      ...(assign && { assign }),
    });

  const peak = (s: Settings): Peak => {
    const pillars = pillarsAt(net, planWith(s), 0, turnbacks);
    const total = (list: Pillar[]) => list.reduce((n, p) => n + p.people, 0);
    return { pillars, demandShare: total(pillars.filter((p) => p.turnback)) / total(pillars) };
  };

  const usualPeak = peak(defaults).pillars;
  const gates = usualPeak.map((p) => p.gate);
  const crossed = usualPeak.reduce((n, p) => n + p.byTrain, 0) / usualPeak.reduce((n, p) => n + p.people, 0);
  const entries = new Map(gates.map((g) => [g, trips.reduce((n, t) => n + (t.from === g ? t.count : 0), 0)]));
  const same = new Map(gates.map((g) => [g, 1]));

  const dispatch = (s: Settings): Dispatch => {
    const plan = planWith(s);
    const rival = (name: string, p: Plan): Rival => ({
      name,
      most: Math.max(...p.steps.map((x) => [...x.backlog.values()].reduce((a, b) => a + b, 0))),
      atEnd: p.backlogAtEnd,
    });
    return {
      plan,
      rivals: [
        rival("我们的方法", plan),
        rival("按进站人数派", planWith(s, (_, buses) => splitByWeight(entries, buses))),
        rival("平均派", planWith(s, (_, buses) => splitByWeight(same, buses))),
      ],
    };
  };

  const open: Closure = new Set();
  const share = hourShare[START_HOUR]!;
  return {
    closed,
    usual: peopleOnTracks(net, trips, splitTrips(net, trips, open, limit), open, share, 1),
    aboard: peopleOnTracks(net, trips, split, closed, share, crossed),
    headwayMin,
    trainEveryMin: incident.shuttle_train.every_min,
    hourShare,
    entryShare: entryShare(trips, turnbacks, gates),
    mainStop: new Map(
      gates.map((g) => [g, split.legs.filter((l) => l.from === g).reduce((a, b) => (b.count > a.count ? b : a)).to]),
    ),
    defaults,
    limits: {
      busCycleMin: assumptions.bus_cycle_min.range,
      cityShare: assumptions.direction_share.range,
      trainCapacity: assumptions.train_capacity_range.value,
      busSeats: [assumptions.bus_single_seats.value, assumptions.bus_double_seats.value],
    },
    cycleNote: assumptions.bus_cycle_min.by_incident.A.why,
    peak,
    dispatch,
  };
}
