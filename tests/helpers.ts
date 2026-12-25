import { readFile } from "node:fs/promises";
import { loadBase, loadIncidentTrips, type Read } from "../src/data/load";
import { type Kind, type Split, splitTrips } from "../src/engine/network";
import { type IncidentId, incidentClosure } from "../src/engine/scenarios";

const file = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

export const read: Read = (name) => file(`data/${name}`);
export const readAnswer = async <T>(name: string): Promise<T> => JSON.parse(await file(`reference/${name}`)) as T;

export const base = await loadBase(read);
export const limit = base.assumptions.reroute_limit_min.value;
export const IDS: IncidentId[] = ["A", "B", "C", "D"];
export const KINDS: Kind[] = ["ok", "reroute", "bridge"];

export function incident(id: IncidentId) {
  const found = base.incidents.find((i) => i.id === id);
  if (!found) throw new Error(`Disruption not found: ${id}`);
  return found;
}

export async function splitIncident(id: IncidentId) {
  const trips = await loadIncidentTrips(read, id);
  const closed = incidentClosure(base.net, incident(id));
  const split: Split = splitTrips(base.net, trips, closed, limit);
  return { trips, closed, split };
}

export const sum = (xs: Iterable<number>): number => [...xs].reduce((a, b) => a + b, 0);
