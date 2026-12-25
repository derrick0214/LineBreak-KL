/**
 * What the controller says: the AI or a person turns it into a form, and only after someone confirms does it change the panel.
 * null = not said, so unknown. Unknown is never treated as 0.
 */
import type { Settings } from "../story/incident";

/** What the AI returns. quote is the controller's own words, for checking. */
export interface SpeechReading {
  now: number | null;
  now_quote: string | null;
  arriving: { buses: number | null; in_min: number | null; quote: string }[];
  duration_min: number | null;
  duration_quote: string | null;
  round_trip_min: number | null;
  round_trip_quote: string | null;
  /** Anything it was not sure about */
  unsure: string | null;
}

/** The form on screen. An empty string = unknown. */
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
  /** Numbers ready for the panel, or null if there are errors */
  settings: Settings | null;
  errors: string[];
}

/** Checks once on confirming. Blanks keep the panel's current numbers. */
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

/** Whether the words the AI quoted were really said. If not, warn the person. */
export const reallySaid = (original: string, quote: string): boolean => quote.trim() !== "" && plain(original).includes(plain(quote));
