import { WebMercatorViewport } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { Map as MapView, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useMemo, useRef } from "react";
import type { Network } from "../engine/network";
import type { Pillar } from "../story/moment";
import type { Moment } from "../story/nov26";
import { basemap } from "./basemap";
import { type LngLat, type Route, trackStretches } from "./geometry";
import { METRES_PER_PERSON, sceneLayers } from "./layers";

setWorkerUrl(workerUrl);

/** 从西边望过去：Lembah Subang 在左，Subang Jaya 在右，市中心在远处 */
const CAMERA = { center: [101.6045, 3.1025] as LngLat, pitch: 54, bearing: 90 };
/** 手机上文字占了下半边，镜头往西移，人柱就会往上 */
const PHONE_CENTER: LngLat = [101.58, 3.099];

/** 屏幕小就拉远，四根人柱都要看得到 */
const zoomFor = (width: number, height: number) => 13.55 + Math.log2(Math.max(0.35, Math.min(width / 1920, height / 1080)));

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  moment: Moment;
}

export function Scene({ net, routes, moment }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const stretches = useMemo(() => trackStretches(net, routes), [net, routes]);

  /** 要贴在画面上的字：[key, 经纬度, 高度] */
  const anchors = useMemo(() => {
    const out: [string, LngLat, number][] = moment.pillars.map((p) => {
      const s = net.stations.get(net.platformsAt(p.gate)[0]!)!;
      return [p.gate, [s.lon, s.lat], p.people * METRES_PER_PERSON];
    });
    const middle = stretches.get([...moment.closed][1]!)!;
    const centre = net.stations.get("KJ15")!;
    out.push(["city", [centre.lon, centre.lat], 0]);
    out.push(["break", middle.route.path.at((middle.from + middle.to) / 2), 0]);
    return out;
  }, [net, moment, stretches]);

  useEffect(() => {
    const map = new MapView({
      container: box.current!,
      style: basemap,
      ...CAMERA,
      ...(box.current!.clientWidth < 700 && { center: PHONE_CENTER }),
      zoom: zoomFor(box.current!.clientWidth, box.current!.clientHeight),
      maxPitch: 70,
      attributionControl: false, // 来源写在页脚
      canvasContextAttributes: { antialias: true },
    });
    const overlay = new MapboxOverlay({ interleaved: false, layers: sceneLayers(net, routes, stretches, moment) });
    map.addControl(overlay);
    const place = () => {
      const { lng, lat } = map.getCenter();
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      const view = new WebMercatorViewport({
        width, height, longitude: lng, latitude: lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(),
      });
      for (const [key, [x, y], z] of anchors) {
        const el = labels.current.get(key);
        const [left, top] = view.project([x, y, z]);
        if (el) el.style.transform = `translate(${left}px, ${top}px)`;
      }
    };
    map.on("move", place);
    map.on("resize", () => {
      map.setZoom(zoomFor(map.getContainer().clientWidth, map.getContainer().clientHeight));
      place();
    });
    place();
    map.once("idle", () => (box.current!.dataset.ready = "true"));
    return () => map.remove();
  }, [net, routes, stretches, moment, anchors]);

  const label = (key: string) => (el: HTMLElement | null) => {
    if (el) labels.current.set(key, el);
    else labels.current.delete(key);
  };
  return (
    <div className="scene">
      <div ref={box} className="map" />
      {moment.pillars.map((p) => (
        <div key={p.gate} ref={label(p.gate)} className="anchor">
          <PillarLabel {...p} />
        </div>
      ))}
      <div ref={label("city")} className="anchor">
        <p className="city-label">KL Sentral</p>
      </div>
      <div ref={label("break")} className="anchor">
        <p className="break-label">
          这一段断了
          <span>只有接驳列车，{moment.trainEveryMin} 分钟一班</span>
        </p>
      </div>
    </div>
  );
}

function PillarLabel({ name, turnback, people, waiting }: Pillar) {
  const n = (x: number) => Math.round(x).toLocaleString("en-US");
  return (
    <div className={turnback ? "pillar-label turnback" : "pillar-label"}>
      <strong>
        {n(people)}
        <small>人</small>
      </strong>
      <span className="station">{name}</span>
      {turnback && <span className="waiting">列车载不走 {n(waiting)} 人</span>}
    </div>
  );
}
