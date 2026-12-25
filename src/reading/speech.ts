/**
 * 调度员的话：AI 或人填成一张表，人确认后才变成面板的数字。
 * null = 没说，也就是不知道。不知道不能当成 0。
 */
import type { Settings } from "../story/incident";

/** AI 交回来的。quote 是原话里的字，给人核对。 */
export interface SpeechReading {
  now: number | null;
  now_quote: string | null;
  arriving: { buses: number | null; in_min: number | null; quote: string }[];
  duration_min: number | null;
  duration_quote: string | null;
  round_trip_min: number | null;
  round_trip_quote: string | null;
  /** 拿不准的地方 */
  unsure: string | null;
}

/** 画面上的表格。空字串 = 不知道。 */
export interface SpeechDraft {
  now: string;
  arriving: { buses: string; inMin: string }[];
  duration: string;
  roundTrip: string;
}

export const EMPTY_SPEECH: SpeechDraft = { now: "", arriving: [], duration: "", roundTrip: "" };

const text = (n: number | null): string => (n === null ? "" : String(n));

export const draftOf = (r: SpeechReading): SpeechDraft => ({
  now: text(r.now),
  arriving: r.arriving.map((b) => ({ buses: text(b.buses), inMin: text(b.in_min) })),
  duration: text(r.duration_min),
  roundTrip: text(r.round_trip_min),
});

const LIMITS = { buses: [0, 200], inMin: [0, 600], duration: [10, 600] } as const;

export interface Checked {
  /** 可以直接用的面板数字；有错就是 null */
  settings: Settings | null;
  errors: string[];
}

/** 确认时检查一次。没填的沿用面板现在的数字。 */
export function applySpeech(draft: SpeechDraft, current: Settings, cycleLimit: readonly [number, number]): Checked {
  const errors: string[] = [];
  const read = (value: string, name: string, [min, max]: readonly [number, number]): number | null => {
    if (value.trim() === "") return null;
    const n = Number(value);
    if (Number.isInteger(n) && n >= min && n <= max) return n;
    errors.push(`${name} must be a whole number from ${min} to ${max}`);
    return null;
  };
  const now = read(draft.now, "Buses now", LIMITS.buses);
  const late = draft.arriving.map((b, i) => {
    const name = `Later batch ${i + 1}`;
    const count = read(b.buses, `${name}: buses`, LIMITS.buses);
    const arrivesAt = read(b.inMin, `${name}: minutes`, LIMITS.inMin);
    if (b.buses.trim() === "") errors.push(`${name}: how many buses? Ask, or remove this batch`);
    if (b.inMin.trim() === "") errors.push(`${name}: how many minutes away? Ask, or remove this batch`);
    return { count: count ?? 0, arrivesAt: arrivesAt ?? 0 };
  });
  const duration = read(draft.duration, "Repair time", LIMITS.duration);
  const roundTrip = read(draft.roundTrip, "Bus round trip", cycleLimit);
  if (errors.length) return { settings: null, errors };
  const [first, ...rest] = current.buses;
  return {
    errors,
    settings: {
      ...current,
      buses: [now === null ? first! : { count: now, arrivesAt: 0 }, ...(late.length ? late : rest)],
      durationMin: duration ?? current.durationMin,
      busCycleMin: roundTrip ?? current.busCycleMin,
    },
  };
}

const plain = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();

/** AI 引的原话是不是真的出现过。没出现就要提醒人。 */
export const reallySaid = (original: string, quote: string): boolean => quote.trim() !== "" && plain(original).includes(plain(quote));
