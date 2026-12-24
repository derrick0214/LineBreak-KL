import { WebMercatorViewport } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { Map as MapView, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Network } from "../engine/network";
import type { Pillar } from "../story/moment";
import type { Moment } from "../story/nov26";
import type { Frame, PillarState } from "../story/timeline";
import { basemap } from "./basemap";
import { cameraAt } from "./camera";
import type { Route } from "./geometry";
import { buildScene } from "./layers";

setWorkerUrl(workerUrl);

/** 底图太慢时，几毫秒后照样开始 */
const PATIENCE = 4000;

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  moment: Moment;
  frame: Frame;
  onReady: () => void;
}

export function Scene({ net, routes, moment, frame, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [view, setView] = useState<{ map: MapView; overlay: MapboxOverlay }>();
  const draw = useMemo(() => buildScene(net, routes, moment), [net, routes, moment]);
  const picture = useMemo(() => draw(frame), [draw, frame]);
  const camera = cameraAt(frame.t, frame.fly, size.width, size.height);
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
        <p className="break-label">
          这一段断了
          <span style={{ opacity: frame.trains }}>只有接驳列车，{moment.trainEveryMin} 分钟一班</span>
        </p>
      </div>
      {moment.pillars.map((p) => {
        const state = picture.pillars.get(p.gate)!;
        return (
          <div key={p.gate} className="anchor" style={{ ...spot.get(p.gate), opacity: state.people > 0 ? 1 : p.turnback ? frame.trains : 0 }}>
            <PillarLabel pillar={p} state={state} />
          </div>
        );
      })}
    </div>
  );
}

function PillarLabel({ pillar: { name, turnback }, state: { people, waiting } }: { pillar: Pillar; state: PillarState }) {
  const n = (x: number) => Math.round(x).toLocaleString("en-US");
  return (
    <div className={turnback ? "pillar-label turnback" : "pillar-label"}>
      {people > 0 && (
        <strong>
          {n(people)}
          <small>人</small>
        </strong>
      )}
      <span className="station">{name}</span>
      {turnback && people > 0 && <span className="waiting">还在等 {n(waiting)} 人</span>}
    </div>
  );
}
