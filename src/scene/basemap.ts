/**
 * 夜里的马来西亚半岛：海、主要道路、建筑，还有小小的地名。镜头平常只看 KL。
 * 底图来自 OpenFreeMap。下载不到时只剩深色背景，路线和人柱照样显示。
 */
import type { GeoJSONSource, Map as MapView, StyleSpecification } from "maplibre-gl";
import type { LngLat } from "./geometry";
import { PACKED } from "./pack";
import { NIGHT } from "./palette";

const roads = (classes: string[]) => ["in", ["get", "class"], ["literal", classes]] as never;

const place = (...classes: string[]) => ["in", ["get", "class"], ["literal", classes]];

const AREAS = ["town", "suburb"];
const QUARTERS = ["quarter", "neighbourhood"];

/** 西马大概的范围：只写自己国家的城市，不写泰国、印尼和新加坡的 */
const PENINSULA = {
  type: "Polygon",
  coordinates: [[[99.6, 6.5], [100.1, 6.75], [100.4, 6.52], [101, 5.72], [101.8, 5.75], [102.1, 6.26], [102.6, 6.3], [103.9, 4.5], [104.5, 2.5], [104.35, 1.3], [104.05, 1.38], [103.85, 1.47], [103.65, 1.42], [103.4, 1.2], [102, 1.95], [101.1, 2.6], [100.4, 3.7], [99.9, 5.2], [99.6, 6.5]]],
};

/** 字用网页自己的字体画，所以没有网络也写得出来 */
const lettering = { "text-field": ["coalesce", ["get", "name:latin"], ["get", "name"]] as never, "text-font": ["IBM Plex Sans Variable"], "text-max-width": 8 };
const ink = { "text-halo-color": NIGHT.ground, "text-halo-width": 1.2 } as const;

/** 小方块多大，和隔多远放一个。远处的会缩小，所以要叠着放。 */
const TILE = 40;
const EVERY = 22;

/** 这些地方（画面上的 [左, 上, 右, 下]）不写底图的地名；跟我们写的站名一样的地名也不写，才不会出现两次。 */
export function keepOut(map: MapView, boxes: readonly (readonly number[])[], names: readonly string[], ground: (x: number, y: number) => LngLat, fromZoom: number) {
  if (!map.hasImage("blank")) map.addImage("blank", { width: TILE, height: TILE, data: new Uint8Array(TILE * TILE * 4) });
  const coordinates = boxes.flatMap(([left, top, right, bottom]) => {
    const spots = (from: number, to: number) => {
      const n = Math.max(1, Math.ceil((to - from) / EVERY));
      return Array.from({ length: n }, (_, i) => from + ((i + 0.5) * (to - from)) / n);
    };
    return spots(left!, right!).flatMap((x) => spots(top!, bottom!).map((y) => ground(x, y)));
  });
  (map.getSource("busy") as GeoJSONSource).setData({ type: "Feature", properties: {}, geometry: { type: "MultiPoint", coordinates } });
  map.setLayerZoomRange("busy", fromZoom, 24);
  for (const [id, classes] of [["areas", AREAS], ["quarters", QUARTERS]] as const) {
    map.setFilter(id, ["all", place(...classes), ["!", ["in", ["coalesce", ["get", "name:latin"], ["get", "name"], ""], ["literal", names]]]] as never);
  }
}

export const basemap: StyleSpecification = {
  version: 8,
  sources: {
    city: {
      type: "vector",
      ...(PACKED ? { tiles: ["pack://{z}/{x}/{y}"], maxzoom: 14 } : { url: "https://tiles.openfreemap.org/planet" }),
      attribution: "© OpenStreetMap contributors, OpenFreeMap",
    },
    // 我们自己的字和柱子在哪里，见 keepOut
    busy: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  light: { anchor: "map", position: [1.2, 250, 50], color: "#a9c1dc", intensity: 0.35 },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": ["interpolate", ["linear"], ["zoom"], 7, NIGHT.groundFar, 10, NIGHT.ground] } },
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
    {
      id: "borders",
      type: "line",
      source: "city",
      "source-layer": "boundary",
      maxzoom: 10,
      filter: ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]] as never,
      paint: { "line-color": NIGHT.border, "line-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.55, 10, 0], "line-width": 0.8 },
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
        // KL 的字写在轨道上面，不要压在一起
        "text-offset": ["match", ["get", "name:latin"], "Kuala Lumpur", ["literal", [0, -1.7]], ["literal", [0, 0]]] as never,
      },
      paint: { ...ink, "text-color": ["match", ["get", "name:latin"], "Kuala Lumpur", "#edf1f5", "#a9b9cb"] as never },
    },
    // 地区：Setapak、Bukit Bintang、Kuchai Lama……拉近了才写更小的花园和住宅区
    ...([
      ["areas", 10.5, AREAS, 11, 14, 1],
      ["quarters", 13.4, QUARTERS, 10, 22, 0.72],
    ] as const).map(([id, minzoom, classes, size, padding, opacity]) => ({
      id,
      type: "symbol" as const,
      source: "city",
      "source-layer": "place",
      minzoom,
      filter: place(...classes) as never,
      layout: { ...lettering, "text-size": size, "text-padding": padding, "symbol-sort-key": ["get", "rank"] as never },
      paint: { ...ink, "text-color": "#d3dfec", "text-opacity": opacity },
    })),
    // 看不见的小方块，排在最上面，所以先占位；底图的地名就会让开
    { id: "busy", type: "symbol", source: "busy", layout: { "icon-image": "blank", "icon-allow-overlap": true, "icon-padding": 0 } },
  ],
};
