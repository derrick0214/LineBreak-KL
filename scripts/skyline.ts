/**
 * From far away the base map has no buildings, so keep a copy of the taller ones in central KL for the cutting page: node scripts/skyline.ts
 *
 * Positions and heights come from OpenStreetMap (ODbL, through OpenFreeMap). Nothing is changed. Some heights were worked out by the map from the number of floors.
 */
import { writeFileSync } from "node:fs";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

const OUT = "src/scene/skyline.json";
const Z = 14;
/** Roughly the city centre: KL Sentral to TRX, up to the north of KLCC */
const BOX = { west: 101.672, east: 101.732, south: 3.108, north: 3.176 };
/** Only buildings at least this many metres tall */
const TALL = 60;

const { tiles } = (await (await fetch("https://tiles.openfreemap.org/planet")).json()) as { tiles: string[] };
const column = (lng: number) => Math.floor(((lng + 180) / 360) * 2 ** Z);
const row = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z);

const seen = new Set<string>();
const features: unknown[] = [];
for (let x = column(BOX.west); x <= column(BOX.east); x++) {
  for (let y = row(BOX.north); y <= row(BOX.south); y++) {
    const url = tiles[0]!.replace("{z}", `${Z}`).replace("{x}", `${x}`).replace("{y}", `${y}`);
    const layer = new VectorTile(new PbfReader(new Uint8Array(await (await fetch(url)).arrayBuffer()))).layers.building;
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer!.feature(i);
      const height = Number(f.properties.render_height);
      if (!(height >= TALL)) continue;
      const { geometry } = f.toGeoJSON(x, y, Z);
      const shapes = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
      for (const shape of shapes) {
        const ring = shape[0]!.map((p) => [Number(p[0]!.toFixed(5)), Number(p[1]!.toFixed(5))]);
        const key = `${ring[0]}|${height}`;
        if (seen.has(key)) continue; // Buildings on a tile edge appear twice
        seen.add(key);
        features.push({ type: "Feature", properties: { h: Math.round(height), b: Math.round(Number(f.properties.render_min_height ?? 0)) }, geometry: { type: "Polygon", coordinates: [ring] } });
      }
    }
  }
}
writeFileSync(OUT, JSON.stringify({ type: "FeatureCollection", features }));
console.log(`${features.length} buildings saved to ${OUT}`);
