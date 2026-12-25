/**
 * 重播的时间轴。画面上的一切都只由「第几秒」决定，
 * 所以暂停、拖动、重播，同一秒永远是同一个画面。
 */
import type { Plan } from "../engine/plan";
import type { Pillar } from "./moment";
import type { Notice } from "./notices";

/**
 * usual：平常　break：断了　setdown：列车掉头放人（一小时）
 * reroute：谁能转线　notices：公告一直改　dispatch：派巴士
 */
export type ChapterKind = "usual" | "break" | "setdown" | "reroute" | "notices" | "dispatch";

export interface Chapter {
  kind: ChapterKind;
  title: string;
  start: number;
  end: number;
}

/** 放人的一小时走 20 秒，之后停住 */
const HOUR_SECONDS = 20;
const MINUTES_PER_SECOND = 60 / HOUR_SECONDS;
/** 派巴士：先淡入 2 秒，走完预计时长，最后停 3 秒 */
const BUSES_IN = 2;
const BUSES_HOLD = 3;
/** 公告：镜头先飞 5 秒，每份公告留 3 秒，互相矛盾的那份留久一点 */
const NOTICE_IN = 5;
const noticeSeconds = (n: Notice): number => (n.state === "conflict" ? 7 : 3);

/** 一班车的人几秒内全部落下 */
export const LANDING = 1;
/** 接驳列车开走：等人落下一半才开始，0.8 秒内载完 */
const LEAVING_AFTER = 0.4;
const LEAVING = 0.8;

const LENGTH: Record<Exclude<ChapterKind, "notices">, number> = { usual: 10, break: 10, setdown: 25, reroute: 12, dispatch: 27 };

export function chaptersOf(list: readonly { kind: ChapterKind; title: string }[], notices: readonly Notice[]): Chapter[] {
  let start = 0;
  return list.map(({ kind, title }) => {
    const length = kind === "notices" ? NOTICE_IN + notices.reduce((n, x) => n + noticeSeconds(x), 0) : LENGTH[kind];
    const c = { kind, title, start, end: start + length };
    start = c.end;
    return c;
  });
}

export const durationOf = (chapters: readonly Chapter[]): number => chapters.at(-1)!.end;

/** 打开时停在哪一秒：人最多、最看得懂的那一刻 */
export function openingOf(chapters: readonly Chapter[]): number {
  const down = chapters.find((c) => c.kind === "setdown");
  return down ? down.end - 0.1 : durationOf(chapters);
}

export interface Frame {
  t: number;
  /** 第几章 */
  index: number;
  kind: ChapterKind;
  /** 镜头：0 = 整个 KL，1 = 断口 */
  fly: number;
  /** 1 = 看整个半岛，0 = 已经到 KL。只有开头几秒。 */
  far: number;
  /** 断口变黑了几成，从中间往两边 */
  cut: number;
  /** 车上的人：0 = 平常，1 = 断线后 */
  broken: number;
  /** 掉头列车的透明度 */
  trains: number;
  /** 放人那一小时的第几分钟。之前是负数，最多 60。 */
  minute: number;
  /** 放人那一小时从第几秒开始 */
  hourStart: number;
  /** 光点沿路线走了几分钟。放人时跟时钟同速。 */
  ride: number;
  /** 放人的人柱：1 = 看得到，派巴士前淡出 */
  replay: number;
  /** 改搭其他线的人淡入 */
  reroute: number;
  /** 派巴士的画面淡入 */
  dispatch: number;
  /** 派巴士的时钟：开始后几分钟 */
  busMinute: number;
  /** 停住时，列车和光点另外又走了几分钟。柱子和时钟不受影响。 */
  idle: number;
  /** 公告的时钟：从午夜算起几分钟。不在公告那一章就是 null。 */
  noticeMinute: number | null;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const between = (t: number, from: number, to: number): number => clamp01((t - from) / (to - from));
export const ease = (x: number): number => x * x * x * (x * (6 * x - 15) + 10);

/** durationMin：调度员预计要修多久 */
export function frameAt(second: number, chapters: readonly Chapter[], notices: readonly Notice[], durationMin: number): Frame {
  const t = Math.min(durationOf(chapters), Math.max(0, second));
  const index = chapters.findLastIndex((c) => t >= c.start);
  const find = (kind: ChapterKind) => chapters.find((c) => c.kind === kind);
  const cut = find("break");
  const bulletin = find("notices");
  const down = find("setdown");
  const reroute = find("reroute");
  const buses = find("dispatch");
  const zoom = cut ?? bulletin;
  const busesAt = buses?.start ?? Infinity;
  const hourStart = down?.start ?? Infinity;
  const busStart = busesAt + BUSES_IN;
  const busEnd = buses ? buses.end - BUSES_HOLD : Infinity;
  const afterHour = down ? (reroute ?? buses) : null;

  // 时钟停住时，车上的人也停住
  const stops: [number, number][] = [
    ...(down ? [[hourStart + HOUR_SECONDS, down.end] as [number, number]] : []),
    ...(buses ? ([[busesAt, busStart], [busEnd, buses.end]] as [number, number][]) : []),
  ];
  const still = stops.reduce((n, [a, b]) => n + Math.min(b - a, Math.max(0, t - a)), 0);
  return {
    t,
    index,
    kind: chapters[index]!.kind,
    fly: zoom ? ease(between(t, zoom.start, zoom.start + 5)) : 0,
    far: chapters.length > 1 && chapters[0]!.kind === "usual" ? 1 - ease(between(t, 0.6, 4)) : 0,
    cut: cut ? ease(between(t, cut.start + 4, cut.start + 6)) : t >= busesAt ? 1 : 0,
    broken: cut ? between(t, cut.start + 4, cut.start + 5.5) : t >= busesAt ? 1 : 0,
    trains: cut && afterHour ? between(t, cut.start + 7.5, cut.start + 9) * (1 - between(t, afterHour.start, afterHour.start + 1)) : 0,
    minute: down ? Math.min(60, (t - hourStart) * MINUTES_PER_SECOND) : -Infinity,
    hourStart,
    ride: (t - still) * MINUTES_PER_SECOND,
    replay: down ? 1 - (buses ? between(t, busesAt, busesAt + 1) : 0) : 0,
    reroute: reroute ? between(t, reroute.start, reroute.start + 2) * (1 - (buses ? between(t, reroute.end - 1, reroute.end) : 0)) : 0,
    dispatch: buses ? between(t, busesAt + 1, busStart) : 0,
    busMinute: buses ? between(t, busStart, busEnd) * durationMin : 0,
    idle: 0,
    noticeMinute: bulletin && t >= bulletin.start && t < bulletin.end ? noticeClock(t - bulletin.start, notices) : null,
  };
}

/** 一份公告出来后，画面用不到一分钟的时钟画完改变 */
export const SETTLE = 0.9;

/** 公告之间的时间长短不一，所以时钟走得快慢不一：每份公告都有时间看 */
function noticeClock(second: number, notices: readonly Notice[]): number {
  let at = NOTICE_IN;
  if (second < at) return notices[0]!.minute - 1;
  for (let i = 0; i + 1 < notices.length; i++) {
    const [a, b] = [notices[i]!, notices[i + 1]!];
    const length = noticeSeconds(a);
    // 先停在这份公告上（只走不到一分钟，让断口有时间画完），最后 0.8 秒时钟才走到下一份
    if (second < at + length) {
      const next = between(second, at + length - 0.8, at + length);
      const now = a.minute + SETTLE * between(second, at, at + 1.2);
      return now + (b.minute - now) * next;
    }
    at += length;
  }
  return notices.at(-1)!.minute + SETTLE;
}

/** 从头算起，这个站已经被放下来几人，其中几人被接驳列车载走 */
export interface PillarState {
  people: number;
  carried: number;
  waiting: number;
}

/** 列车一班一班到，接驳列车一班一班走，最后刚好等于计算出来的整小时人数 */
export function pillarAt(p: Pillar, t: number, hourStart: number): PillarState {
  const second = (minute: number) => hourStart + minute / MINUTES_PER_SECOND;
  const people = p.landings.reduce((n, l) => n + l.people * clamp01((t - second(l.minute)) / LANDING), 0);
  const gone = p.departures.reduce((n, d) => n + d.people * clamp01((t - second(d.minute) - LEAVING_AFTER) / LEAVING), 0);
  const carried = Math.min(people, gone);
  return { people, carried, waiting: people - carried };
}

/** 一班车在第几秒到 */
export const secondOf = (minute: number, hourStart: number): number => hourStart + minute / MINUTES_PER_SECOND;

/** minute：从午夜算起几分钟 */
export function clockText(minute: number): string {
  const m = Math.floor(minute + 1e-6);
  return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, "0")}`;
}

/** 方案里正在进行的那一步 */
export function stepAt(plan: Plan, minute: number): Plan["steps"][number] {
  return plan.steps.findLast((s) => s.at <= minute + 1e-6) ?? plan.steps[0]!;
}

/** 这一刻有几辆巴士在跑。用不到的不算。 */
export const busesOut = (plan: Plan, minute: number): number => [...stepAt(plan, minute).buses.values()].reduce((a, b) => a + b, 0);

/** 这一刻每个站几人在等，都是整数，加起来等于总数四舍五入。各自四舍五入的话，加起来会差一两个人。 */
export function wholeWaiting(plan: Plan, minute: number): Map<string, number> {
  const exact = [...stepAt(plan, minute).backlog.keys()].map((gate) => ({ gate, n: waitingAt(plan, gate, minute) }));
  const out = new Map(exact.map(({ gate, n }) => [gate, Math.floor(n)]));
  let left = Math.round(exact.reduce((a, { n }) => a + n, 0)) - [...out.values()].reduce((a, b) => a + b, 0);
  // 零头最大的先补上一个人
  for (const { gate } of exact.sort((a, b) => (b.n % 1) - (a.n % 1))) {
    if (left-- <= 0) break;
    out.set(gate, out.get(gate)! + 1);
  }
  return out;
}

/** 这一刻某个站还有几人在等。每一步之间照直线变化。 */
export function waitingAt(plan: Plan, gate: string, minute: number): number {
  const i = plan.steps.indexOf(stepAt(plan, minute));
  const { at, backlog } = plan.steps[i]!;
  const before = plan.steps[i - 1]?.backlog.get(gate) ?? 0;
  const length = plan.steps.length > 1 ? plan.steps[1]!.at - plan.steps[0]!.at : 1;
  return before + (backlog.get(gate)! - before) * clamp01((minute - at) / length);
}
