import type { Range } from "../engine/plan";

export const people = (x: number): string => Math.round(x).toLocaleString("en-US");
export const percent = (x: number): string => `${Math.round(x * 100)}%`;
export const span = ({ min, max }: Range): string => (min === max ? `${min}` : `${min} 至 ${max}`);

/** 还差几辆，一定用范围说 */
export function shortText(short: Range): string {
  if (short.max === 0) return "巴士数量够";
  if (short.min === 0) return `最多还差 ${short.max} 辆`;
  return `还差 ${span(short)} 辆`;
}
