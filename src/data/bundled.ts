/** How the website reads data: bundled into the page, so it works without a network. */
import type { Read } from "./load";

const files = import.meta.glob<string>("../../data/*.{csv,json,geojson}", { query: "?raw", import: "default" });

export const readBundled: Read = (name) => {
  const open = files[`../../data/${name}`];
  if (!open) throw new Error(`Data file not found: ${name}`);
  return open();
};
