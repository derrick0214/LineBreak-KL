/**
 * The timeline of the replay. Everything on screen depends only on the second,
 * so pausing, dragging or replaying always shows the same picture at the same second.
 */
import type { Plan } from "../engine/plan";
import type { Pillar } from "./moment";
import type { Notice } from "./notices";

/**
 * usual: ordinary day. break: the line is cut. setdown: trains turn back and let people off (one hour).
 * reroute: who can switch lines. notices: the story keeps changing. dispatch: buses go out
 */
export type ChapterKind = "usual" | "break" | "setdown" | "reroute" | "notices" | "dispatch";

export interface Chapter {
  kind: ChapterKind;
  title: string;
  start: number;
  end: number;
}

/** The hour of letting people off takes 20 seconds, then stops */
const HOUR_SECONDS = 20;
const MINUTES_PER_SECOND = 60 / HOUR_SECONDS;
/** Buses: fade in for 2 seconds, run the expected time, then hold for 3 seconds */
const BUSES_IN = 2;
const BUSES_HOLD = 3;
/** Notices: the camera flies for 5 seconds, each notice stays for 3, and the ones that disagree stay a little longer */
const NOTICE_IN = 5;
const noticeSeconds = (n: Notice): number => (n.state === "conflict" ? 4 : 3);

/** Seconds for one train's people to land */
export const LANDING = 1;
/** Shuttle trains: start once half the people have landed, done in 0.8 seconds */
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

/** Which second to open at: the moment with the most people, the easiest to understand */
export function openingOf(chapters: readonly Chapter[]): number {
  const down = chapters.find((c) => c.kind === "setdown");
  return down ? down.end - 0.1 : durationOf(chapters);
}

/** Which second to play from on opening: just before the line breaks */
export function playFrom(chapters: readonly Chapter[]): number {
  const broken = chapters.find((c) => c.kind !== "usual");
  return broken ? Math.max(0, broken.start - 2) : 0;
}

export interface Frame {
  t: number;
  /** Which chapter */
  index: number;
  kind: ChapterKind;
  /** Camera: 0 = all of KL, 1 = the break */
  fly: number;
  /** 1 = the whole peninsula, 0 = already at KL. Only in the first few seconds. */
  far: number;
  /** How much of the break has gone black, from the middle outwards */
  cut: number;
  /** People on trains: 0 = usual, 1 = after the cut */
  broken: number;
  /** Opacity of the trains that turn back */
  trains: number;
  /** Which minute of the hour when people are let off. Negative before it, 60 at most. */
  minute: number;
  /** The second when that hour begins */
  hourStart: number;
  /** Minutes the dots have travelled. Same speed as the clock while people are let off. */
  ride: number;
  /** Columns of people let off: 1 = visible, faded out before the buses */
  replay: number;
  /** Fade-in of people taking other lines */
  reroute: number;
  /** Fade-in of the bus chapter */
  dispatch: number;
  /** Clock of the bus chapter: minutes since the start */
  busMinute: number;
  /** Extra minutes trains and dots moved while paused. Columns and clock are not affected. */
  idle: number;
  /** Clock of the notices, in minutes from midnight. null outside that chapter. */
  noticeMinute: number | null;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const between = (t: number, from: number, to: number): number => clamp01((t - from) / (to - from));
export const ease = (x: number): number => x * x * x * (x * (6 * x - 15) + 10);

/** durationMin: the expected repair time */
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

  // When the clock stops, people on trains stop too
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

/** After a notice appears, the drawing changes within a minute on the clock */
export const SETTLE = 0.9;

/** Notices are unevenly spaced, so the clock runs unevenly: each one gets time to be read */
function noticeClock(second: number, notices: readonly Notice[]): number {
  let at = NOTICE_IN;
  if (second < at) return notices[0]!.minute - 1;
  for (let i = 0; i + 1 < notices.length; i++) {
    const [a, b] = [notices[i]!, notices[i + 1]!];
    const length = noticeSeconds(a);
    // Stay on this notice first (under a minute, enough to draw the break), then move to the next in the last 0.8 seconds
    if (second < at + length) {
      const next = between(second, at + length - 0.8, at + length);
      const now = a.minute + SETTLE * between(second, at, at + 1.2);
      return now + (b.minute - now) * next;
    }
    at += length;
  }
  return notices.at(-1)!.minute + SETTLE;
}

/** People let off at this station so far, and how many of them shuttle trains have taken */
export interface PillarState {
  people: number;
  carried: number;
  waiting: number;
}

/** Trains arrive and shuttle trains leave one by one, ending exactly at the calculated total for the hour */
export function pillarAt(p: Pillar, t: number, hourStart: number): PillarState {
  const second = (minute: number) => hourStart + minute / MINUTES_PER_SECOND;
  const people = p.landings.reduce((n, l) => n + l.people * clamp01((t - second(l.minute)) / LANDING), 0);
  const gone = p.departures.reduce((n, d) => n + d.people * clamp01((t - second(d.minute) - LEAVING_AFTER) / LEAVING), 0);
  const carried = Math.min(people, gone);
  return { people, carried, waiting: people - carried };
}

/** The second a train arrives */
export const secondOf = (minute: number, hourStart: number): number => hourStart + minute / MINUTES_PER_SECOND;

/** minute: from midnight */
export function clockText(minute: number): string {
  const m = Math.floor(minute + 1e-6);
  return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, "0")}`;
}

/** The step of the plan in progress */
export function stepAt(plan: Plan, minute: number): Plan["steps"][number] {
  return plan.steps.findLast((s) => s.at <= minute + 1e-6) ?? plan.steps[0]!;
}

/** Buses on the road at this moment, not counting unused ones */
export const busesOut = (plan: Plan, minute: number): number => [...stepAt(plan, minute).buses.values()].reduce((a, b) => a + b, 0);

/** Whole numbers of people waiting at each station, adding up to the rounded total. Rounding each one alone would be off by one or two. */
export function wholeWaiting(plan: Plan, minute: number): Map<string, number> {
  const exact = [...stepAt(plan, minute).backlog.keys()].map((gate) => ({ gate, n: waitingAt(plan, gate, minute) }));
  const out = new Map(exact.map(({ gate, n }) => [gate, Math.floor(n)]));
  let left = Math.round(exact.reduce((a, { n }) => a + n, 0)) - [...out.values()].reduce((a, b) => a + b, 0);
  // Give the largest fractions the missing person first
  for (const { gate } of exact.sort((a, b) => (b.n % 1) - (a.n % 1))) {
    if (left-- <= 0) break;
    out.set(gate, out.get(gate)! + 1);
  }
  return out;
}

/** People still waiting at a station at this moment, changing in a straight line between steps. */
export function waitingAt(plan: Plan, gate: string, minute: number): number {
  const i = plan.steps.indexOf(stepAt(plan, minute));
  const { at, backlog } = plan.steps[i]!;
  const before = plan.steps[i - 1]?.backlog.get(gate) ?? 0;
  const length = plan.steps.length > 1 ? plan.steps[1]!.at - plan.steps[0]!.at : 1;
  return before + (backlog.get(gate)! - before) * clamp01((minute - at) / length);
}
