/**
 * 读取 data/ 里的资料，跟计算分开。
 * read 由外面传入：测试读硬盘，网页用 fetch。
 */
import { Network, type Track, type Trip } from "../engine/network";
import type { Assumptions, Incident, IncidentId } from "../engine/scenarios";

export type Read = (file: string) => Promise<string>;

/** 平常人数，加上当天真实人数。from 和 to 是闸口编号 */
export interface IncidentTrip extends Trip {
  actual: number;
  /** true = 平常人数是用反方向代替的 */
  estimated: boolean;
}

export interface BaseData {
  net: Network;
  hourShare: number[];
  incidents: Incident[];
  assumptions: Assumptions;
}

export async function loadBase(read: Read): Promise<BaseData> {
  const [stations, edges, transfers, hours, incidents, assumptions] = await Promise.all(
    ["stations.csv", "edges.csv", "transfers.csv", "hourly_profile_ktm2025.csv", "incidents.json", "assumptions.json"].map(read),
  );
  const net = new Network(
    parseCsv(stations!, ["id", "gate_id", "name", "line", "lat", "lon"]).map((r) => ({
      id: r.id,
      gate: r.gate_id,
      name: r.name,
      line: r.line,
      lat: toNumber(r.lat),
      lon: toNumber(r.lon),
    })),
    parseCsv(edges!, ["from", "to", "minutes"]).map((r): Track => ({ from: r.from, to: r.to, minutes: toNumber(r.minutes) })),
    parseCsv(transfers!, ["from", "to", "minutes_assumed"]).map(
      (r): Track => ({ from: r.from, to: r.to, minutes: toNumber(r.minutes_assumed) }),
    ),
  );
  const hourShare = new Array<number>(24).fill(NaN);
  for (const r of parseCsv(hours!, ["hour", "share_percent"])) hourShare[toNumber(r.hour)] = toNumber(r.share_percent) / 100;
  if (hourShare.length !== 24 || hourShare.some(Number.isNaN)) throw new Error("每小时比例没有齐 24 个小时");
  return {
    net,
    hourShare,
    incidents: (JSON.parse(incidents!) as { incidents: Incident[] }).incidents,
    assumptions: JSON.parse(assumptions!) as Assumptions,
  };
}

/** 平常工作日 */
export async function loadTypicalTrips(read: Read): Promise<Trip[]> {
  return parseCsv(await read("od_typical_weekday.csv"), ["from", "to", "normal"]).map((r) => ({
    from: r.from,
    to: r.to,
    count: toNumber(r.normal),
  }));
}

export async function loadIncidentTrips(read: Read, id: IncidentId): Promise<IncidentTrip[]> {
  return parseCsv(await read(`od_incident_${id}.csv`), ["from", "to", "normal", "actual", "estimated"]).map((r) => ({
    from: r.from,
    to: r.to,
    count: toNumber(r.normal),
    actual: toNumber(r.actual),
    estimated: r.estimated === "1",
  }));
}

/** 平常工作日，某条线在某一分钟（从午夜算起）几分钟一班车 */
export async function loadHeadway(read: Read, line: string): Promise<(minute: number) => number> {
  const minutes = (s: string) => toNumber(s.split(":")[0]!) * 60 + toNumber(s.split(":")[1]!);
  const table = parseCsv(await read("headways_weekday.csv"), ["line", "start_time", "end_time", "headway_secs"])
    .filter((r) => r.line === line)
    .map((r) => ({ from: minutes(r.start_time), to: minutes(r.end_time), every: toNumber(r.headway_secs) / 60 }));
  return (minute) => {
    const row = table.find((r) => r.from <= minute && minute < r.to);
    if (!row) throw new Error(`找不到 ${line} 线第 ${minute} 分钟的班次`);
    return row.every;
  };
}

/** 只支持没有引号的 CSV。格式不对就报错，不会静静读错。 */
export function parseCsv<K extends string>(text: string, columns: readonly K[]): Record<K, string>[] {
  const [head, ...lines] = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const names = head!.split(",");
  const at = columns.map((c) => {
    const i = names.indexOf(c);
    if (i < 0) throw new Error(`CSV 少了 ${c} 这一栏`);
    return i;
  });
  return lines.map((line, n) => {
    const cells = line.split(",");
    if (cells.length !== names.length || line.includes('"')) throw new Error(`CSV 第 ${n + 2} 行格式不对：${line}`);
    return Object.fromEntries(columns.map((c, i) => [c, cells[at[i]!]!])) as Record<K, string>;
  });
}

/** 空格子不能当成 0 */
function toNumber(s: string): number {
  const n = s.trim() === "" ? NaN : Number(s);
  if (!Number.isFinite(n)) throw new Error(`不是数字：「${s}」`);
  return n;
}
