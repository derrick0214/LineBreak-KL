/**
 * Builds the offline version: one HTML file that opens with a double click, no network and nothing to install.
 *
 *   npm run offline          makes offline/LineBreak-KL.html
 *   npm run offline tiles    downloads the street map again (needs a network), then builds
 *
 * The base map is from OpenFreeMap / OpenStreetMap (ODbL), the buildings from scripts/buildings.ts. Only tiles seen in these replays are kept.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { build, createServer } from "vite";

const OUT = "offline";
const TILES = `${OUT}/tiles`;
const FILE = `${OUT}/LineBreak-KL.html`;

/** Walk through every day from the start and note which tiles are used */
async function saveTiles() {
  rmSync(TILES, { recursive: true, force: true });
  mkdirSync(TILES, { recursive: true });
  const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: "error" });
  await server.listen();
  const browser = await chromium.launch({ channel: "msedge" });
  /** Tile name -> URL */
  const wanted = new Map<string, string>();
  /** Tiles with our own buildings, they are already on this computer */
  const blocks = new Set<string>();
  const visit = async (slug: string, width: number, height: number) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("request", (r) => {
      const own = /\/city\/(\d+-\d+-\d+)\.pbf$/.exec(new URL(r.url()).pathname);
      if (own) blocks.add(own[1]!);
      const at = /\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(new URL(r.url()).pathname);
      if (at) wanted.set(at.slice(1).join("-"), r.url());
    });
    await page.goto(`http://localhost:5199/#${slug}`);
    await page.waitForSelector("[data-ready]");
    const slider = page.getByRole("slider", { name: "Timeline" });
    const end = (await slider.count()) ? Number(await slider.getAttribute("max")) : 0;
    if (slug !== "talk") await page.waitForSelector("[data-arrived]"); // Also keep the tiles seen while flying from the peninsula to KL
    if (slug === "pick") {
      await page.waitForFunction(() => document.querySelector<HTMLElement>(".map")?.dataset.settled === "true", null, { timeout: 15_000 });
      await page.getByRole("button", { name: "Choose from a list" }).click(); // The camera differs while the list is open
    }
    await page.waitForTimeout(500);
    for (let t = 0; t <= end; t += t > 10 && t < 16 ? 0.5 : 2) {
      if (end) await slider.fill(String(t));
      await page.waitForFunction(() => document.querySelector<HTMLElement>(".map")?.dataset.settled === "true", null, { timeout: 15_000 });
    }
    await page.close();
  };
  const slugs = ["2026-11-26", "2026-12-08", "2026-05-12", "2026-05-28", "pick", "talk"];
  for (const [w, h] of [[1920, 1080], [1366, 768], [2560, 1440], [390, 844]] as const) await Promise.all(slugs.map((s) => visit(s, w, h)));
  await browser.close();
  await server.close();
  // Coarse tiles for the whole peninsula, so zooming out works offline too
  const [sample] = [...wanted.values()];
  const column = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
  const row = (lat: number, z: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);
  for (let z = 4; z <= 8; z++) {
    for (let x = column(99.4, z); x <= column(104.6, z); x++) {
      for (let y = row(6.9, z); y <= row(1.1, z); y++) wanted.set(`${z}-${x}-${y}`, sample!.replace(/\/\d+\/\d+\/\d+\.pbf$/, `/${z}/${x}/${y}.pbf`));
    }
  }
  // The opening view turns all the way round, and people drag it, so keep the city centre in every direction
  for (const [z, reach] of [[14, 3], [13, 3], [12, 2], [11, 1], [10, 1], [9, 1]] as const) {
    const [x, y] = [column(101.7085, z), row(3.1525, z)];
    for (let i = x - reach; i <= x + reach; i++) {
      for (let j = y - reach; j <= y + reach; j++) {
        wanted.set(`${z}-${i}-${j}`, sample!.replace(/\/\d+\/\d+\/\d+\.pbf$/, `/${z}/${i}/${j}.pbf`));
        if (z >= 12) blocks.add(`${z}-${i}-${j}`);
      }
    }
  }
  for (const name of blocks) if (existsSync(`public/city/${name}.pbf`)) writeFileSync(`${TILES}/city-${name}.gz`, gzipSync(readFileSync(`public/city/${name}.pbf`), { level: 9 }));
  // Download after the walk: when the camera moves fast the browser may not keep the content
  const list = [...wanted];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let next = list.pop(); next; next = list.pop()) {
        const response = await fetch(next[1]);
        if (!response.ok) throw new Error(`Could not download base map tile ${next[0]}: ${response.status}`);
        writeFileSync(`${TILES}/${next[0]}.gz`, gzipSync(Buffer.from(await response.arrayBuffer()), { level: 9 }));
      }
    }),
  );
  console.log(`Saved ${wanted.size} tiles and ${blocks.size} with buildings`);
}

/** Bundle into one file that can go straight into a <script> */
async function bundle(input: string) {
  const result = await build({
    mode: "offline",
    logLevel: "error",
    base: "./",
    build: { write: false, assetsInlineLimit: () => true, cssCodeSplit: false, chunkSizeWarningLimit: 1e6, rolldownOptions: { input, output: { format: "iife" } } },
  });
  const files = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []));
  return (what: string, ending: string): string => {
    const found = files.filter((f) => f.fileName.endsWith(ending));
    if (found.length !== 1) throw new Error(`Expected exactly one ${what}, got: ${files.map((f) => f.fileName).join(", ")}`);
    const f = found[0]!;
    return f.type === "chunk" ? f.code : Buffer.from(f.source).toString("utf8");
  };
}

async function pack() {
  const worker = (await bundle("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs"))("map worker", ".js");
  const only = await bundle("index.html");
  const app = only("main program", ".js");
  const css = only("stylesheet", ".css");
  const tiles = Object.fromEntries(readdirSync(TILES).map((n) => [n.replace(".gz", "").replaceAll("-", "/"), readFileSync(`${TILES}/${n}`).toString("base64")]));
  const safe = (code: string) => code.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LineBreak KL (offline)</title>
<link rel="icon" href="data:,">
<style>${css.replaceAll("</style", "<\\/style")}</style>
</head>
<body>
<div id="root"></div>
<script type="text/plain" id="map-worker">${safe(worker)}</script>
<script type="text/plain" id="city-lights">${readFileSync("public/city/windows.bin").toString("base64")}</script>
<script type="application/json" id="map-tiles">${JSON.stringify(tiles)}</script>
<script>${safe(app)}</script>
</body>
</html>
`;
  writeFileSync(FILE, html);
  copyFileSync("public/demo-sharp.mp4", `${OUT}/LineBreak-KL-demo.mp4`); // The page looks for it in its own folder
  writeFileSync(`${OUT}/README.txt`, "Double-click LineBreak-KL.html. It needs no internet.\r\nKeep LineBreak-KL-demo.mp4 in the same folder: it is the video behind \"Watch demo\".\r\n");
  console.log(`Done: ${FILE}, ${(Buffer.byteLength(html) / 1e6).toFixed(1)} MB, ${Object.keys(tiles).length} tiles`);
}

rmSync(FILE, { force: true }); // If the build fails, do not leave an old file that might get recorded
if (process.argv[2] === "tiles" || !existsSync(TILES)) await saveTiles();
await pack();
