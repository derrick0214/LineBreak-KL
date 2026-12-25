/**
 * Offline version: the street map and the map's worker are both inside the one HTML file.
 * Only the file made by npm run offline has them. The normal page never uses this.
 */
import { addProtocol, setWorkerUrl } from "maplibre-gl";

export const PACKED = import.meta.env.MODE === "offline";

export const inPage = (id: string): string => {
  const text = document.getElementById(id)?.textContent;
  if (!text) throw new Error(`The offline file is incomplete: ${id} is missing`);
  return text;
};

export function openPack(): void {
  setWorkerUrl(URL.createObjectURL(new Blob([inPage("map-worker")], { type: "text/javascript" })));
  const tiles = JSON.parse(inPage("map-tiles")) as Record<string, string>;
  addProtocol("pack", async ({ url }) => {
    const packed = tiles[url.slice("pack://".length)];
    if (!packed) throw new Error("This tile was not packed"); // The map falls back to a coarser tile
    const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
    const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return { data: await new Response(plain).arrayBuffer() };
  });
}
