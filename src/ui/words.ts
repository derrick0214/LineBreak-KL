import type { Plan, Range } from "../engine/plan";

export const people = (x: number): string => Math.round(x).toLocaleString("en-US");
export const percent = (x: number): string => `${Math.round(x * 100)}%`;
/** 60 -> 1 小时，95 -> 95 分钟 */
export const hours = (min: number): string => (min % 60 === 0 ? `${min / 60} 小时` : `${min} 分钟`);
export const span = ({ min, max }: Range): string => (min === max ? `${min}` : `${min} 至 ${max}`);

/**
 * 还差几辆，一定用范围说。
 * trusted = false：资料不齐，人数偏少，所以不能说「够」或「最多」。
 */
export function shortText({ busesShort: short, busesNeeded }: Plan, trusted = true): string {
  if (!trusted) return short.max === 0 ? "资料不齐，说不准" : `恐怕不止差 ${span(short)} 辆`;
  if (busesNeeded.max === 0) return "不用派巴士";
  if (short.max === 0) return "巴士数量够";
  if (short.min === 0) return `最多还差 ${short.max} 辆`;
  return `还差 ${span(short)} 辆`;
}
