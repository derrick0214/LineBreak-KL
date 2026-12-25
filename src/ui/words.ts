import type { Plan, Range } from "../engine/plan";

export const people = (x: number): string => Math.round(x).toLocaleString("en-US");
export const percent = (x: number): string => `${Math.round(x * 100)}%`;
/** 60 -> 1 hour，95 -> 95 min */
export const hours = (min: number): string => (min % 60 === 0 ? `${min / 60} hour${min === 60 ? "" : "s"}` : `${min} min`);
export const span = ({ min, max }: Range): string => (min === max ? `${min}` : `${min} to ${max}`);
export const buses = (n: number): string => `${n} bus${n === 1 ? "" : "es"}`;
export const sentence = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

/**
 * 还差几辆，一定用范围说。
 * trusted = false：资料不齐，人数偏少，所以不能说「够」或「最多」。
 */
export function shortText({ busesShort: short, busesNeeded }: Plan, trusted = true): string {
  if (!trusted) return short.max === 0 ? "Not enough data to say" : `Likely more than ${span(short)} buses short`;
  if (busesNeeded.max === 0) return "No buses needed";
  if (short.max === 0) return "Enough buses";
  if (short.min === 0) return `Up to ${buses(short.max)} short`;
  return `${span(short)} buses short`;
}

/** 接在「如果派出几辆，」后面的半句 */
export function shortClause({ busesShort: short, busesNeeded }: Plan, trusted: boolean, none: boolean): string {
  const more = none ? "" : " more";
  if (!trusted) return short.max === 0 ? "the data is too thin to say if that is enough" : `probably over ${span(short)}${more} are needed at the peak`;
  if (busesNeeded.max === 0) return "no buses are needed";
  if (short.max === 0) return "that is enough";
  if (short.min === 0) return `up to ${short.max}${more} are needed at the peak`;
  return `${span(short)}${more} are needed at the peak`;
}
