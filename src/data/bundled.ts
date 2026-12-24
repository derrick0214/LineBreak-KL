/** 网页版的读取方式：资料打包在网页里，断网也读得到。 */
import type { Read } from "./load";

const files = import.meta.glob<string>("../../data/*.{csv,json,geojson}", { query: "?raw", import: "default" });

export const readBundled: Read = (name) => {
  const open = files[`../../data/${name}`];
  if (!open) throw new Error(`找不到资料：${name}`);
  return open();
};
