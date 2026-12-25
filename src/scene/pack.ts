/**
 * 离线版：街道底图和地图的后台程序都放在同一个 HTML 里。
 * 只有 npm run offline 做出来的文件才有这些；平常的网页不会用到。
 */
import { addProtocol, setWorkerUrl } from "maplibre-gl";

export const PACKED = import.meta.env.MODE === "offline";

const inPage = (id: string): string => {
  const text = document.getElementById(id)?.textContent;
  if (!text) throw new Error(`离线文件不完整：缺 ${id}`);
  return text;
};

export function openPack(): void {
  setWorkerUrl(URL.createObjectURL(new Blob([inPage("map-worker")], { type: "text/javascript" })));
  const tiles = JSON.parse(inPage("map-tiles")) as Record<string, string>;
  addProtocol("pack", async ({ url }) => {
    const packed = tiles[url.slice("pack://".length)];
    if (!packed) throw new Error("没有打包这一格"); // 地图会改用比较粗的那一格
    const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
    const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return { data: await new Response(plain).arrayBuffer() };
  });
}
