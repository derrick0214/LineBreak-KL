/**
 * 重播的时间轴。画面上的一切都只由「第几秒」决定，
 * 所以暂停、拖动、重播，同一秒永远是同一个画面。
 */
import type { Plan } from "../engine/plan";
import type { Pillar } from "./moment";

export interface Chapter {
  title: string;
  start: number;
  end: number;
}

export const CHAPTERS: readonly Chapter[] = [
  { title: "平常的星期四", start: 0, end: 10 },
  { title: "轨道断电", start: 10, end: 20 },
  { title: "整车人被放下来", start: 20, end: 45 },
  { title: "派巴士", start: 45, end: 72 },
];
export const DISPATCH = CHAPTERS.length - 1;
export const DURATION = CHAPTERS.at(-1)!.end;

/** 第 20 秒 = 8:00，第 40 秒 = 9:00，之后画面停住 */
const CLOCK_START = 20;
const CLOCK_END = 40;
const MINUTES_PER_SECOND = 60 / (CLOCK_END - CLOCK_START);
/** 派巴士：时钟回到 8:00，第 69 秒走完预计的时长 */
const BUSES_START = 47;
const BUSES_END = 69;

/** 一班车的人几秒内全部落下 */
export const LANDING = 1;
/** 接驳列车开走：等人落下一半才开始，0.8 秒内载完 */
const LEAVING_AFTER = 0.4;
const LEAVING = 0.8;

export interface Frame {
  t: number;
  chapter: number;
  /** 镜头：0 = 整个 KL，1 = 断口 */
  fly: number;
  /** 断口变黑了几成，从中间往两边 */
  cut: number;
  /** 车上的人：0 = 平常，1 = 断线后 */
  broken: number;
  /** 掉头列车的透明度 */
  trains: number;
  /** 8 点后几分钟。8 点前是负数，最多 60。 */
  minute: number;
  /** 光点沿路线走了几分钟。重播时跟时钟同速。 */
  ride: number;
  /** 前面的人柱淡出 */
  replay: number;
  /** 派巴士的画面淡入 */
  dispatch: number;
  /** 派巴士的时钟：8 点后几分钟 */
  busMinute: number;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const between = (t: number, from: number, to: number): number => clamp01((t - from) / (to - from));
const ease = (x: number): number => x * x * x * (x * (6 * x - 15) + 10);

export const secondOf = (minute: number): number => CLOCK_START + minute / MINUTES_PER_SECOND;

/** durationMin：调度员预计要修多久 */
export function frameAt(second: number, durationMin: number): Frame {
  const t = Math.min(DURATION, Math.max(0, second));
  const running = Math.min(t, CLOCK_END);
  return {
    t,
    chapter: CHAPTERS.findLastIndex((c) => t >= c.start),
    fly: ease(between(t, 10, 15)),
    cut: ease(between(t, 14, 16)),
    broken: between(t, 14, 15.5),
    trains: between(t, 17.5, 19) * (1 - between(t, 45, 46)),
    minute: (running - CLOCK_START) * MINUTES_PER_SECOND,
    ride: (running + between(t, BUSES_START, BUSES_END) * (BUSES_END - BUSES_START)) * MINUTES_PER_SECOND,
    replay: 1 - between(t, 45, 46),
    dispatch: between(t, 46, 47),
    busMinute: between(t, BUSES_START, BUSES_END) * durationMin,
  };
}

/** 从 8 点算起，这个站已经被放下来几人，其中几人被接驳列车载走 */
export interface PillarState {
  people: number;
  carried: number;
  waiting: number;
}

/**
 * 每班列车放下一样多的人，每班接驳列车载走一样多的人，
 * 到 9 点刚好等于计算出来的整小时人数。
 */
export function pillarAt(p: Pillar, t: number, headwayMin: number, shuttleMin: number): PillarState {
  const people = p.people * progress(t, headwayMin, 0, LANDING);
  const carried = Math.min(people, p.byTrain * progress(t, shuttleMin, LEAVING_AFTER, LEAVING));
  return { people, carried, waiting: people - carried };
}

/** 一小时内几班车 */
export function runsPerHour(everyMin: number): number {
  const runs = 60 / everyMin;
  if (!Number.isInteger(runs)) throw new Error(`${everyMin} 分钟一班，一小时分不完`);
  return runs;
}

function progress(t: number, everyMin: number, delay: number, lasts: number): number {
  const runs = runsPerHour(everyMin);
  let done = 0;
  for (let i = 1; i <= runs; i++) done += clamp01((t - secondOf(i * everyMin) - delay) / lasts);
  return done / runs;
}

export function clockText(minute: number): string {
  const m = Math.floor(Math.max(0, minute) + 1e-6);
  return `${8 + Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/** 方案里正在进行的那一步 */
export function stepAt(plan: Plan, minute: number): Plan["steps"][number] {
  return plan.steps.findLast((s) => s.at <= minute + 1e-6) ?? plan.steps[0]!;
}

/** 这一刻某个站还有几人在等。每一步之间照直线变化。 */
export function waitingAt(plan: Plan, gate: string, minute: number): number {
  const i = plan.steps.indexOf(stepAt(plan, minute));
  const { at, backlog } = plan.steps[i]!;
  const before = plan.steps[i - 1]?.backlog.get(gate) ?? 0;
  const length = plan.steps.length > 1 ? plan.steps[1]!.at - plan.steps[0]!.at : 1;
  return before + (backlog.get(gate)! - before) * clamp01((minute - at) / length);
}
