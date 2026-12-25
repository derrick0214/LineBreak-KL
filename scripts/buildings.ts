/**
 * Every building around the lines with its height, cut into map tiles: node scripts/buildings.ts
 *
 * Outlines come from OpenStreetMap (ODbL, through OpenFreeMap). Most of them have no height there and all look 5 m tall,
 * so those heights come from Google Open Buildings 2.5D Temporal (2023, offered under CC BY 4.0 or ODbL; ODbL is used here).
 * They are estimates from satellite pictures, never more than 100 m. A height that OpenStreetMap does know is kept.
 *
 * Also saves where the lit windows in the city centre are. Those are only for show.
 */
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { VectorTile } from "@mapbox/vector-tile";
import { fromUrl } from "geotiff";
import { PbfReader, PbfWriter } from "pbf";
import { seeded } from "../src/scene/random.ts";

const OUT = "public/city";
const BOX = { west: 101.41, east: 101.82, south: 2.905, north: 3.27 };
const Z = 14;
const EXTENT = 4096;
/** What the base map says when it does not know */
const UNKNOWN = 5;
/** Metres per cell when reading the heights */
const CELL = 4;
const GOOGLE = "https://storage.googleapis.com/open-buildings-temporal-data/v1";
/** The lit windows: middle of the city centre, how far out in metres, and the lowest building with lights */
const LIGHTS = { lng: 101.7085, lat: 3.1525, reach: 4600, lowest: 9 };

const column = (lng: number) => ((lng + 180) / 360) * 2 ** Z;
const row = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z;
const lngOf = (x: number) => (x / 2 ** Z) * 360 - 180;
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** Z))) * 180) / Math.PI;

/** Metres east and north in UTM zone 47, which the height pictures use */
function utm(lng: number, lat: number): [number, number] {
  const [a, f, k] = [6378137, 1 / 298.257223563, 0.9996];
  const e2 = f * (2 - f);
  const ep = e2 / (1 - e2);
  const p = (lat * Math.PI) / 180;
  const n = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const t = Math.tan(p) ** 2;
  const c = ep * Math.cos(p) ** 2;
  const A = (((lng - 99) * Math.PI) / 180) * Math.cos(p);
  const m = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64) * p - ((3 * e2) / 8 + (3 * e2 ** 2) / 32) * Math.sin(2 * p) + ((15 * e2 ** 2) / 256) * Math.sin(4 * p));
  return [k * n * (A + ((1 - t + c) * A ** 3) / 6) + 500000, k * (m + n * Math.tan(p) * ((A * A) / 2 + ((5 - t + 9 * c) * A ** 4) / 24))];
}

/** Heights in metres on a grid, 0 = no building there */
async function readHeights(): Promise<(lng: number, lat: number) => number> {
  const [x0, y0] = utm(BOX.west - 0.02, BOX.south - 0.02).map(Math.floor) as [number, number];
  const [x1, y1] = utm(BOX.east + 0.02, BOX.north + 0.02).map(Math.ceil) as [number, number];
  const [w, h] = [Math.floor((x1 - x0) / CELL), Math.floor((y1 - y0) / CELL)];
  const grid = new Uint8Array(w * h);
  interface Source { uris: string[]; affineTransform: { translateX: number; translateY: number }; dimensions: { width: number; height: number } }
  const index = (await (await fetch(`${GOOGLE}/manifests/31_EPSG_32647_2023_06_30.json`)).json()) as { tilesets: { sources: Source[] }[] };
  const files = index.tilesets.flatMap((t) => t.sources).map((s) => {
    const { translateX: left, translateY: top } = s.affineTransform;
    return { url: `${GOOGLE}/geotiffs/3${s.uris[0]}`, left, top, right: left + s.dimensions.width / 2, bottom: top - s.dimensions.height / 2 };
  }).filter((s) => s.left < x1 && s.right > x0 && s.top > y0 && s.bottom < y1);
  await Promise.all(files.map(async (s) => {
    const tif = await fromUrl(s.url);
    // The coarsest copy that still has a point every CELL metres
    let image = await tif.getImage(0);
    for (let i = 1; i < (await tif.getImageCount()); i++) {
      const smaller = await tif.getImage(i);
      if ((s.right - s.left) / smaller.getWidth() <= CELL && smaller.getWidth() < image.getWidth()) image = smaller;
    }
    const size = (s.right - s.left) / image.getWidth();
    const [left, right, top, bottom] = [Math.max(x0, s.left), Math.min(x1, s.right), Math.min(y1, s.top), Math.max(y0, s.bottom)];
    const [wide, tall] = [Math.round((right - left) / CELL), Math.round((top - bottom) / CELL)];
    if (wide < 1 || tall < 1) return;
    const window = [Math.floor((left - s.left) / size), Math.floor((s.top - top) / size), Math.ceil((right - s.left) / size), Math.ceil((s.top - bottom) / size)];
    const [, height, presence] = (await image.readRasters({ window, width: wide, height: tall, resampleMethod: "nearest" })) as unknown as ArrayLike<number>[];
    const [ox, oy] = [Math.round((left - x0) / CELL), Math.round((y1 - top) / CELL)];
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < wide; x++) {
        const [X, Y, at] = [ox + x, oy + y, y * wide + x];
        if (X < w && Y < h && presence![at]! > 0.2) grid[Y * w + X] = Math.min(255, Math.round(height![at]!));
      }
    }
  }));
  console.log(`Heights read from ${files.length} pictures`);
  return (lng, lat) => {
    const [x, y] = utm(lng, lat);
    const [i, j] = [Math.floor((x - x0) / CELL), Math.floor((y1 - y) / CELL)];
    return i < 0 || j < 0 || i >= w || j >= h ? 0 : grid[j * w + i]!;
  };
}

type Ring = [number, number][];
interface Building {
  /** In tile units. The first ring is the outline, the others are holes */
  rings: Ring[];
  h: number;
  b: number;
  /** Square metres */
  area: number;
  /** Picks one of a few close colours, so streets do not look like one block */
  shade: number;
}

function inside(ring: Ring, x: number, y: number): boolean {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i]!, ring[j]!];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) yes = !yes;
  }
  return yes;
}

const areaOf = (ring: Ring) => ring.reduce((n, [x, y], i) => n + x * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * y, 0) / 2;

/** Writes one map tile in the usual format (Mapbox Vector Tile 2.1) with a single layer, building */
function encode(list: readonly Building[]): Uint8Array {
  const out = new PbfWriter();
  const values = new Map<number, number>();
  const value = (n: number) => values.get(n) ?? (values.set(n, values.size), values.size - 1);
  out.writeMessage(3, (_: null, layer: PbfWriter) => {
    layer.writeVarintField(15, 2);
    layer.writeStringField(1, "building");
    for (const { rings, h, b, area, shade } of list) {
      const tags = [0, value(h), 1, value(shade), ...(b > 0 ? [2, value(b)] : []), ...(area > 900 ? [3, value(1)] : [])];
      const shape: number[] = [];
      let [px, py] = [0, 0];
      const zigzag = (n: number) => (n << 1) ^ (n >> 31);
      const step = ([x, y]: [number, number]) => {
        shape.push(zigzag(x - px), zigzag(y - py));
        [px, py] = [x, y];
      };
      for (const ring of rings) {
        shape.push(9);
        step(ring[0]!);
        shape.push(((ring.length - 1) << 3) | 2);
        for (const p of ring.slice(1)) step(p);
        shape.push(15);
      }
      layer.writeMessage(2, (_: null, f: PbfWriter) => {
        f.writePackedVarint(2, tags);
        f.writeVarintField(3, 3);
        f.writePackedVarint(4, shape);
      }, null);
    }
    for (const key of ["h", "s", "b", "big"]) layer.writeStringField(3, key);
    for (const n of values.keys()) layer.writeMessage(4, (_: null, v: PbfWriter) => v.writeVarintField(5, n), null);
    layer.writeVarintField(5, EXTENT);
  }, null);
  return out.finish();
}

const heightAt = await readHeights();
const { tiles } = (await (await fetch("https://tiles.openfreemap.org/planet")).json()) as { tiles: string[] };
const columns = [Math.floor(column(BOX.west)), Math.floor(column(BOX.east))] as const;
const rows = [Math.floor(row(BOX.north)), Math.floor(row(BOX.south))] as const;
const jobs: [number, number][] = [];
for (let x = columns[0]; x <= columns[1]; x++) for (let y = rows[0]; y <= rows[1]; y++) jobs.push([x, y]);
const city = new Map<string, Building[]>();
const count = { known: 0, estimated: 0, none: 0 };

async function read(x: number, y: number) {
  const url = tiles[0]!.replace("{z}", `${Z}`).replace("{x}", `${x}`).replace("{y}", `${y}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download tile ${x}/${y}: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const layer = bytes.length ? new VectorTile(new PbfReader(bytes)).layers.building : undefined;
  const list: Building[] = [];
  const unit = (40075016.7 / 2 ** Z / EXTENT) * Math.cos((latOf(y + 0.5) * Math.PI) / 180);
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer!.feature(i);
    if (f.properties.hide_3d) continue; // Drawn again in parts
    const shapes: Ring[][] = [];
    for (const points of f.loadGeometry()) {
      const all = points.map((p): [number, number] => [p.x, p.y]);
      const ring = all.filter((p, k) => k === 0 || p[0] !== all[k - 1]![0] || p[1] !== all[k - 1]![1]);
      if (ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]) ring.pop();
      if (ring.length < 3) continue;
      if (areaOf(ring) > 0) shapes.push([ring]);
      else shapes.at(-1)?.push(ring);
    }
    for (const rings of shapes) {
      const outline = rings[0]!;
      const area = areaOf(outline) * unit * unit;
      if (area < 12) continue;
      const [xs, ys] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
      const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      let h = Number(f.properties.render_height ?? UNKNOWN);
      if (h !== UNKNOWN && h > 0) count.known++;
      else {
        const seen: number[] = [];
        const look = (px: number, py: number) => {
          const m = heightAt(lngOf(x + px / EXTENT), latOf(y + py / EXTENT));
          if (m) seen.push(m);
        };
        const step = CELL / unit;
        for (let px = left + step / 2; px < right; px += step) for (let py = top + step / 2; py < bottom; py += step) if (inside(outline, px, py)) look(px, py);
        if (!seen.length) look((left + right) / 2, (top + bottom) / 2);
        seen.sort((a, b) => a - b);
        // The edges of a roof read too low, so look above the middle value
        h = seen.length ? Math.max(3, seen[Math.floor(seen.length * 0.7)]!) : UNKNOWN;
        count[seen.length ? "estimated" : "none"]++;
      }
      list.push({ rings, h: Math.round(h), b: Math.round(Number(f.properties.render_min_height ?? 0)), area, shade: Math.abs(Math.round(left * 7 + top * 13)) % 6 });
    }
  }
  city.set(`${x}/${y}`, list);
}
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let next = jobs.pop(); next; next = jobs.pop()) await read(...next);
}));
console.log(`Buildings: ${count.known} with a height in OpenStreetMap, ${count.estimated} estimated by Google, ${count.none} unknown and left at ${UNKNOWN} m`);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let size = 0;
const save = (name: string, bytes: Uint8Array) => {
  writeFileSync(`${OUT}/${name}`, bytes);
  size += statSync(`${OUT}/${name}`).size;
};
for (const [at, list] of city) save(`${Z}-${at.replace("/", "-")}.pbf`, encode(list));
/** From further away: half the detail each time, and only what can still be seen */
for (const [z, small, low] of [[13, 150, 14], [12, 700, 30]] as const) {
  const by = 2 ** (Z - z);
  const coarse = new Map<string, Building[]>();
  for (const [at, list] of city) {
    const [x, y] = at.split("/").map(Number) as [number, number];
    const key = `${Math.floor(x / by)}-${Math.floor(y / by)}`;
    const [dx, dy] = [(x % by) * EXTENT, (y % by) * EXTENT];
    const mine = coarse.get(key) ?? [];
    coarse.set(key, mine);
    for (const one of list) {
      if (one.area < small && one.h < low) continue;
      // Leave out the copies that stick out over the edge of the finer tile
      const [cx, cy] = [one.rings[0]!.reduce((n, p) => n + p[0], 0) / one.rings[0]!.length, one.rings[0]!.reduce((n, p) => n + p[1], 0) / one.rings[0]!.length];
      if (cx < 0 || cy < 0 || cx >= EXTENT || cy >= EXTENT) continue;
      const outline = one.rings[0]!.map(([px, py]): [number, number] => [Math.round((px + dx) / by), Math.round((py + dy) / by)]).filter((p, i, all) => i === 0 || p[0] !== all[i - 1]![0] || p[1] !== all[i - 1]![1]);
      if (outline.length >= 3 && areaOf(outline) > 0) mine.push({ ...one, rings: [outline] });
    }
  }
  for (const [key, list] of coarse) save(`${z}-${key}.pbf`, encode(list));
}

/** Lit windows on the walls: x and y in metres from the middle (times 4), height in metres. Four 16-bit numbers each, the last one is a random number for the colour. */
const random = seeded(5);
const spots: number[] = [];
const east = 111320 * Math.cos((LIGHTS.lat * Math.PI) / 180);
for (const [at, list] of [...city].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const [x, y] = at.split("/").map(Number) as [number, number];
  for (const { rings, h, b } of list) {
    if (h <= LIGHTS.lowest) continue;
    const ring = rings[0]!.map(([px, py]): [number, number] => [(lngOf(x + px / EXTENT) - LIGHTS.lng) * east, (latOf(y + py / EXTENT) - LIGHTS.lat) * 111320]);
    const middle = [ring.reduce((n, p) => n + p[0], 0) / ring.length, ring.reduce((n, p) => n + p[1], 0) / ring.length] as const;
    const away = Math.hypot(...middle);
    if (away > LIGHTS.reach || rings[0]!.some(([px, py]) => px < 0 || py < 0) || rings[0]!.every(([px, py]) => px > EXTENT || py > EXTENT)) continue;
    // Fewer and fewer towards the edge, so the lights do not end in a line
    const lit = 0.3 * Math.min(1, (LIGHTS.reach - away) / 2200);
    const [across, up] = away > 1500 ? [13, 8] : [9, 5];
    for (let i = 0; i < ring.length; i++) {
      const [p, q] = [ring[i]!, ring[(i + 1) % ring.length]!];
      const wide = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (let s = across / 2; s < wide; s += across) {
        for (let z = b + 5; z < h - 2; z += up) {
          if (random() >= lit) continue;
          // A little in front of the wall, or the wall would swallow it
          const [wx, wy] = [p[0] + ((q[0] - p[0]) * s) / wide, p[1] + ((q[1] - p[1]) * s) / wide];
          const out = 1 + 1.2 / (Math.hypot(wx - middle[0], wy - middle[1]) || 1);
          spots.push(Math.round((middle[0] + (wx - middle[0]) * out) * 4), Math.round((middle[1] + (wy - middle[1]) * out) * 4), z, Math.floor(random() * 1000));
        }
      }
    }
  }
}
save("windows.bin", new Uint8Array(Int16Array.from(spots).buffer));
console.log(`${spots.length / 4} windows. ${(size / 1e6).toFixed(1)} MB in ${OUT}`);
