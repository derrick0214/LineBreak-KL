/** 把 data/incidents.json 和 data/assumptions.json 变成计算要的输入。 */
import type { Closure, Network, Pair } from "./network";
import type { PlanInput, ShuttleTrain } from "./plan";

export type IncidentId = "A" | "B" | "C" | "D";

export interface IncidentNotice {
  time: string;
  what: string;
  /** slow 人工驾驶，split 两端折返，conflict 跟别的说法矛盾，restored 恢复 */
  state?: "slow" | "split" | "conflict" | "restored";
  confidence: "official" | "news" | "post" | "unknown";
  note?: string;
}

/** 只列出用到的栏位 */
export interface Incident {
  id: IncidentId;
  date: string;
  title: string;
  closed_edges: Pair[];
  /** 列车掉头的站，用闸口编号 */
  turnback: Record<string, string>;
  shuttle_train: { every_min: number; stations: string[] } | null;
  /** null = 找不到 */
  buses: { count: number | null; note: string };
  timeline: IncidentNotice[];
  sources: string[];
}

export interface Assumptions {
  bus_single_seats: { value: number };
  bus_double_seats: { value: number };
  bus_cycle_min: { range: [number, number]; by_incident: Record<IncidentId, { value: number; low: number | null; high: number | null; why: string }> };
  train_capacity_range: { value: [number, number] };
  reroute_limit_min: { value: number };
  step_min: { value: number };
  min_bus_per_station: { value: number };
  direction_share: { value: number; range: [number, number] };
}

export const incidentClosure = (net: Network, incident: Incident): Closure => net.close(incident.closed_edges);

/** 车型不明，所以载客量一定要由外面决定 */
export function incidentTrain(incident: Incident, capacity: number): ShuttleTrain | null {
  const t = incident.shuttle_train;
  return t && { gates: t.stations, everyMin: t.every_min, capacity };
}

/** 这场断线的假设值。画面可以再改。 */
export function assumedValues(
  a: Assumptions,
  id: IncidentId,
): Pick<PlanInput, "busSeats" | "busCycleMin" | "cityShare" | "stepMin" | "minBusPerStation"> {
  return {
    busSeats: a.bus_single_seats.value,
    busCycleMin: a.bus_cycle_min.by_incident[id].value,
    cityShare: a.direction_share.value,
    stepMin: a.step_min.value,
    minBusPerStation: a.min_bus_per_station.value,
  };
}
