/** 11 月 26 日早上 8 点至 9 点：被放下来的人最多的一小时。 */
import { type BaseData, loadHeadway, loadIncidentTrips, type Read } from "../data/load";
import { type Closure, splitTrips } from "../engine/network";
import { makePlan } from "../engine/plan";
import { assumedValues, incidentClosure, incidentTrain } from "../engine/scenarios";
import { entryShare, peopleOnTracks, type Pillar, pillarsAt } from "./moment";

/** 开始时间没有官方说法，从 6 点算起是假设 */
const START_HOUR = 6;
const PEAK_HOUR = 8;

export interface Moment {
  closed: Closure;
  pillars: Pillar[];
  /** 平常这一刻，车上的人 */
  usual: Map<string, number>;
  /** 断线后，车上的人 */
  aboard: Map<string, number>;
  /** 平常几分钟一班车。当天实际的班次不知道。 */
  headwayMin: number;
  /** 两个折返站占 4 个站进站人数的几成 */
  entryShare: number;
  /** 两个折返站占接驳需求的几成 */
  demandShare: number;
  trainCapacity: number;
  trainEveryMin: number;
  cityShare: number;
}

export async function nov26Peak({ net, hourShare, incidents, assumptions }: BaseData, read: Read): Promise<Moment> {
  const incident = incidents.find((i) => i.id === "A");
  if (!incident) throw new Error("找不到 11 月 26 日的资料");
  const [trips, headwayMin] = await Promise.all([loadIncidentTrips(read, "A"), loadHeadway(read, "KJ", PEAK_HOUR)]);
  const closed = incidentClosure(net, incident);
  const split = splitTrips(net, trips, closed, assumptions.reroute_limit_min.value);
  const trainCapacity = assumptions.train_capacity_range.value[0]; // 车型不明，用最小的
  const train = incidentTrain(incident, trainCapacity);
  if (!train) throw new Error("11 月 26 日应该有接驳列车");
  const assumed = assumedValues(assumptions, "A");
  const plan = makePlan(net, {
    legs: split.legs, closed, hourShare, train, buses: [], countWaiting: true,
    startMin: START_HOUR * 60, durationMin: (PEAK_HOUR + 1 - START_HOUR) * 60, ...assumed,
  });
  const turnbacks = Object.values(incident.turnback);
  const pillars = pillarsAt(net, plan, (PEAK_HOUR - START_HOUR) * 60, turnbacks);
  const total = (list: Pillar[], of: "people" | "byTrain") => list.reduce((n, p) => n + p[of], 0);
  const people = total(pillars, "people");
  const open: Closure = new Set();
  const share = hourShare[PEAK_HOUR]!;
  return {
    closed,
    pillars,
    headwayMin,
    usual: peopleOnTracks(net, trips, splitTrips(net, trips, open, assumptions.reroute_limit_min.value), open, share, 1),
    aboard: peopleOnTracks(net, trips, split, closed, share, total(pillars, "byTrain") / people),
    entryShare: entryShare(trips, turnbacks, pillars.map((p) => p.gate)),
    demandShare: total(pillars.filter((p) => p.turnback), "people") / people,
    trainCapacity,
    trainEveryMin: train.everyMin,
    cityShare: assumed.cityShare,
  };
}
