import { WebMercatorViewport } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { Map as MapView, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Network } from "../engine/network";
import type { Pillar } from "../story/moment";
import type { Nov26 } from "../story/nov26";
import type { Frame } from "../story/timeline";
import { basemap } from "./basemap";
import { cameraAt } from "./camera";
import type { Route } from "./geometry";
import { buildScene, type Live, type PillarText } from "./layers";

setWorkerUrl(workerUrl);

/** 底图太慢时，几毫秒后照样开始 */
const PATIENCE = 4000;

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  day: Nov26;
  live: Live;
  frame: Frame;
  /** 右边的面板开着 */
  panel: boolean;
  onReady: () => void;
}

export function Scene({ net, routes, day, live, frame, panel, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [view, setView] = useState<{ map: MapView; overlay: MapboxOverlay }>();
  const draw = useMemo(() => buildScene(net, routes, day), [net, routes, day]);
  const picture = useMemo(() => draw(frame, live), [draw, frame, live]);
  const camera = cameraAt(frame.t, frame.fly, panel ? 1 - frame.replay : 0, size.width, size.height);
  const firstCamera = useRef(camera);

  useEffect(() => {
    const map = new MapView({
      container: box.current!,
      style: basemap,
      ...firstCamera.current,
      interactive: false, // 镜头由时间轴决定
      attributionControl: false, // 来源写在页脚
      canvasContextAttributes: { antialias: true },
    });
    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay);
    map.on("resize", () => {
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      setSize({ width, height });
    });
    setView({ map, overlay });
    return () => {
      setView(undefined);
      map.remove();
    };
  }, []);

  useEffect(() => {
    if (!view) return;
    const timer = setTimeout(onReady, PATIENCE);
    view.map.once("idle", onReady);
    return () => {
      clearTimeout(timer);
      view.map.off("idle", onReady);
    };
  }, [view, onReady]);

  useLayoutEffect(() => {
    if (!view) return;
    view.map.jumpTo(camera);
    view.overlay.setProps({ layers: picture.layers });
  });

  const [longitude, latitude] = camera.center;
  const screen = new WebMercatorViewport({ ...size, ...camera, longitude, latitude });
  const spot = new Map(
    picture.anchors.map(({ key, at, metres }) => {
      const [x, y] = screen.project([...at, metres]);
      return [key, { transform: `translate(${x}px, ${y}px)` }];
    }),
  );
  return (
    <div className="scene">
      <div ref={box} className="map" />
      <div className="anchor" style={spot.get("city")}>
        <p className="city-label">KL Sentral</p>
      </div>
      <div className="anchor" style={{ ...spot.get("break"), opacity: frame.cut }}>
        <p className={frame.dispatch > 0 ? "break-label lower" : "break-label"}>
          这一段断了
          <span style={{ opacity: Math.max(frame.trains, frame.dispatch) }}>
            只有接驳列车{frame.dispatch > 0 && "和巴士"}，列车 {day.trainEveryMin} 分钟一班
          </span>
        </p>
      </div>
      {live.peak.pillars.map((p) => {
        const text = picture.pillars.get(p.gate)!;
        const shown = text.people === null ? frame.dispatch : text.people > 0 ? frame.replay : p.turnback ? frame.trains : 0;
        return (
          <div key={p.gate} className="anchor" style={{ ...spot.get(p.gate), opacity: shown }}>
            <PillarLabel pillar={p} text={text} />
          </div>
        );
      })}
    </div>
  );
}

function PillarLabel({ pillar: { name, turnback }, text: { people, waiting } }: { pillar: Pillar; text: PillarText }) {
  const n = (x: number) => Math.round(x).toLocaleString("en-US");
  const onlyWaiting = people === null;
  return (
    <div className={turnback ? "pillar-label turnback" : "pillar-label"}>
      {(onlyWaiting || people > 0) && (
        <strong className={onlyWaiting ? (Math.round(waiting) > 0 ? "still" : "still nobody") : undefined}>
          {n(people ?? waiting)}
          <small>{onlyWaiting ? "人在等" : "人"}</small>
        </strong>
      )}
      <span className="station">{name}</span>
      {turnback && !onlyWaiting && people > 0 && <span className="waiting">还在等 {n(waiting)} 人</span>}
    </div>
  );
}
