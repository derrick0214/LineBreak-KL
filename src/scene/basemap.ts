/**
 * 夜里的 KL：只有水、主要道路和建筑，没有文字。
 * 底图来自 OpenFreeMap。下载不到时只剩深色背景，路线和人柱照样显示。
 */
import type { StyleSpecification } from "maplibre-gl";
import { PACKED } from "./pack";
import { NIGHT } from "./palette";

const roads = (classes: string[]) => ["in", ["get", "class"], ["literal", classes]] as never;

export const basemap: StyleSpecification = {
  version: 8,
  sources: {
    city: {
      type: "vector",
      ...(PACKED ? { tiles: ["pack://{z}/{x}/{y}"], maxzoom: 14 } : { url: "https://tiles.openfreemap.org/planet" }),
      attribution: "© OpenStreetMap contributors, OpenFreeMap",
    },
  },
  light: { anchor: "map", position: [1.2, 250, 50], color: "#a9c1dc", intensity: 0.35 },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": NIGHT.ground } },
    { id: "water", type: "fill", source: "city", "source-layer": "water", paint: { "fill-color": NIGHT.water } },
    {
      id: "streets",
      type: "line",
      source: "city",
      "source-layer": "transportation",
      minzoom: 11.5,
      filter: roads(["tertiary", "secondary", "minor"]),
      paint: { "line-color": NIGHT.street, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 15, 1.6] },
    },
    {
      id: "highways",
      type: "line",
      source: "city",
      "source-layer": "transportation",
      filter: roads(["motorway", "trunk", "primary"]),
      paint: { "line-color": NIGHT.highway, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 4] },
    },
    {
      id: "buildings",
      type: "fill-extrusion",
      source: "city",
      "source-layer": "building",
      minzoom: 13,
      paint: {
        "fill-extrusion-color": NIGHT.building,
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.9,
      },
    },
  ],
};
