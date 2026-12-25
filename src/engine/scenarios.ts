/** Turns data/incidents.json and data/assumptions.json into inputs for the calculation. */
import type { Closure, Network, Pair } from "./network";
import type { PlanInput, ShuttleTrain } from "./plan";

export type IncidentId = "A" | "B" | "C" | "D";

export interface IncidentNotice {
  time: string;
  what: string;
  /** slow = driven manually, split = trains turn back at both ends, conflict = contradicts another statement, restored = back to normal */
  state?: "slow" | "split" | "conflict" | "restored";
  confidence: "official" | "news" | "post" | "unknown";
  note?: string;
}

/** Only the fields we use */
export interface Incident {
  id: IncidentId;
  date: string;
  title: string;
  closed_edges: Pair[];
  /** Where trains turn back, as gate ids */
  turnback: Record<string, string>;
  shuttle_train: { every_min: number; stations: string[] } | null;
  /** null = not found */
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

/** The train type is unknown, so capacity has to be decided by the caller */
export function incidentTrain(incident: Incident, capacity: number): ShuttleTrain | null {
  const t = incident.shuttle_train;
  return t && { gates: t.stations, everyMin: t.every_min, capacity };
}

/** Assumptions for this disruption. They can be changed on the page. */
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
