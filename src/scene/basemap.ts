/**
 * The Malaysian peninsula: sea, main roads, buildings and small place names. The camera normally shows only KL.
 * The base map comes from OpenFreeMap. If it cannot load, only the background is left and the lines and columns still show.
 */
import type { GeoJSONSource, Map as MapView, StyleSpecification } from "maplibre-gl";
import type { LngLat } from "./geometry";
import { PACKED } from "./pack";
import skyline from "./skyline.json";
import type { Tone } from "./palette";

const roads = (classes: string[]) => ["in", ["get", "class"], ["literal", classes]] as never;

const place = (...classes: string[]) => ["in", ["get", "class"], ["literal", classes]];

/** Place names go in the middle first and step aside if they touch something */
const SIDES: ("center" | "bottom" | "top" | "left" | "right")[] = ["center", "bottom", "top", "left", "right"];
const AREAS = ["town", "suburb"];
const QUARTERS = ["quarter", "neighbourhood"];

/** Rough outline of Peninsular Malaysia: only its own cities, none from Thailand, Indonesia or Singapore */
const PENINSULA = {
  type: "Polygon",
  coordinates: [[[99.6, 6.5], [100.1, 6.75], [100.4, 6.52], [101, 5.72], [101.8, 5.75], [102.1, 6.26], [102.6, 6.3], [103.9, 4.5], [104.5, 2.5], [104.35, 1.3], [104.05, 1.38], [103.85, 1.47], [103.65, 1.42], [103.4, 1.2], [102, 1.95], [101.1, 2.6], [100.4, 3.7], [99.9, 5.2], [99.6, 6.5]]],
};

/** Text uses the page's own font, so it works without a network */
const lettering = { "text-field": ["coalesce", ["get", "name:latin"], ["get", "name"]] as never, "text-font": ["IBM Plex Sans Variable"], "text-max-width": 8 };

/** How many times taller the city-centre towers are drawn from far away */
const TALLER = 2.2;

/** Show or hide the city-centre towers */
export function showSkyline(map: MapView, on: boolean): void {
  map.setPaintProperty("skyline", "fill-extrusion-opacity", on ? 0.92 : 0);
}

/** Within this many metres of a station counts as near the network */
const NEARBY = 3500;

/** Size of the small tiles and how far apart to put them. Distant ones shrink, so they overlap. */
const TILE = 40;
const EVERY = 22;

/** No base map names in these places ([left, top, right, bottom] on screen), and none that repeat a station name of ours. tracks: points along the lines, which names step away from. */
export function keepOut(map: MapView, stations: readonly LngLat[], tracks: readonly LngLat[], boxes: readonly (readonly number[])[], names: readonly string[], ground: (x: number, y: number) => LngLat, fromZoom: number) {
  for (const [name, size] of [["blank", TILE], ["thin", 10]] as const) {
    if (!map.hasImage(name)) map.addImage(name, { width: size, height: size, data: new Uint8Array(size * size * 4) });
  }
  const coordinates = boxes.flatMap(([left, top, right, bottom]) => {
    const spots = (from: number, to: number) => {
      const n = Math.max(1, Math.ceil((to - from) / EVERY));
      return Array.from({ length: n }, (_, i) => from + ((i + 0.5) * (to - from)) / n);
    };
    return spots(left!, right!).flatMap((x) => spots(top!, bottom!).map((y) => ground(x, y)));
  });
  (map.getSource("busy") as GeoJSONSource).setData({
    type: "FeatureCollection",
    features: [["blank", coordinates], ["thin", tracks]].map(([icon, at]) => ({ type: "Feature", properties: { icon }, geometry: { type: "MultiPoint", coordinates: at as LngLat[] } })),
  });
  map.setLayerZoomRange("busy", fromZoom, 24);
  // From far away only show names near the network. Outer suburbs such as Serendah and Rawang appear when closer
  const close = ["any", [">=", ["zoom"], 12], ["<", ["distance", { type: "MultiPoint", coordinates: stations }], NEARBY]];
  for (const [id, classes] of [["areas", AREAS], ["quarters", QUARTERS]] as const) {
    map.setFilter(id, ["all", place(...classes), close, ["!", ["in", ["coalesce", ["get", "name:latin"], ["get", "name"], ""], ["literal", names]]]] as never);
  }
}

export function basemap(tone: Tone): StyleSpecification {
  const ink = { "text-halo-color": tone.ground, "text-halo-width": 1.2 } as const;
  return {
    version: 8,
    sources: {
      city: {
        type: "vector",
        ...(PACKED ? { tiles: ["pack://{z}/{x}/{y}"], maxzoom: 14 } : { url: "https://tiles.openfreemap.org/planet" }),
        attribution: "© OpenStreetMap contributors, OpenFreeMap",
      },
      // Where our own labels and columns are, see keepOut
      busy: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      // Taller buildings in the city centre. The base map has none from far away, so we bring our own (scripts/skyline.ts)
      skyline: { type: "geojson", data: skyline as GeoJSON.FeatureCollection },
    },
    light: { anchor: "map", position: [1.2, 250, 50], color: tone.sun, intensity: 0.35 },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": ["interpolate", ["linear"], ["zoom"], 7, tone.groundFar, 10, tone.ground] } },
      { id: "water", type: "fill", source: "city", "source-layer": "water", paint: { "fill-color": tone.water } },
      {
        id: "streets",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        minzoom: 11.5,
        filter: roads(["tertiary", "secondary", "minor"]),
        paint: { "line-color": tone.street, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 15, 1.6] },
      },
      {
        id: "highways",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        filter: roads(["motorway", "trunk", "primary"]),
        paint: { "line-color": tone.highway, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 4] },
      },
      {
        id: "buildings",
        type: "fill-extrusion",
        source: "city",
        "source-layer": "building",
        minzoom: 13,
        paint: {
          "fill-extrusion-color": tone.building,
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.9,
        },
      },
      {
        // Only on the cutting page. Drawn taller from far away so they can be seen, back to their real height up close
        id: "skyline",
        type: "fill-extrusion",
        source: "skyline",
        maxzoom: 13,
        paint: {
          "fill-extrusion-color": tone.skyline,
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 11, ["*", TALLER, ["get", "h"]], 13, ["get", "h"]],
          "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], 11, ["*", TALLER, ["get", "b"]], 13, ["get", "b"]],
          "fill-extrusion-opacity": 0,
        },
      },
      {
        id: "borders",
        type: "line",
        source: "city",
        "source-layer": "boundary",
        maxzoom: 10,
        filter: ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]] as never,
        paint: { "line-color": tone.border, "line-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.55, 10, 0], "line-width": 0.8 },
      },
      {
        id: "towns",
        type: "symbol",
        source: "city",
        "source-layer": "place",
        maxzoom: 10.5,
        filter: ["all", place("city"), ["within", PENINSULA]] as never,
        layout: {
          ...lettering,
          "text-size": ["match", ["get", "name:latin"], "Kuala Lumpur", 17, 12] as never,
          "symbol-sort-key": ["match", ["get", "name:latin"], "Kuala Lumpur", -1, ["get", "rank"]] as never,
          "text-padding": 6,
          // Put KL above the tracks so they do not overlap
          "text-offset": ["match", ["get", "name:latin"], "Kuala Lumpur", ["literal", [0, -1.7]], ["literal", [0, 0]]] as never,
        },
        paint: { ...ink, "text-color": ["match", ["get", "name:latin"], "Kuala Lumpur", tone.capital, tone.town] as never },
      },
      // Areas: Setapak, Bukit Bintang, Kuchai Lama and so on. Smaller neighbourhoods appear only up close
      ...([
        ["areas", 10.5, AREAS, 11, 14, ["interpolate", ["linear"], ["zoom"], 10.5, 0.55, 12.5, 1]],
        ["quarters", 13.4, QUARTERS, 10, 22, 0.72],
      ] as const).map(([id, minzoom, classes, size, padding, opacity]) => ({
        id,
        type: "symbol" as const,
        source: "city",
        "source-layer": "place",
        minzoom,
        filter: place(...classes) as never,
        layout: { ...lettering, "text-variable-anchor": SIDES, "text-radial-offset": 0.7, "text-size": size, "text-padding": padding, "symbol-sort-key": ["get", "rank"] as never },
        paint: { ...ink, "text-color": tone.area, "text-opacity": opacity as never },
      })),
      // Invisible tiles in the top layer, placed first, so the base map's names make way
      { id: "busy", type: "symbol", source: "busy", layout: { "icon-image": ["get", "icon"], "icon-allow-overlap": true, "icon-padding": 0 } },
    ],
  };
}

/** Switches between day and night: only the colours change, not the camera, names or reserved places */
export function repaint(map: MapView, tone: Tone) {
  const { layers, light } = basemap(tone);
  for (const { id, ...layer } of layers) {
    for (const [name, value] of Object.entries("paint" in layer ? layer.paint! : {})) if (name !== "fill-extrusion-opacity") map.setPaintProperty(id, name as never, value as never);
  }
  map.setLight(light!);
}
