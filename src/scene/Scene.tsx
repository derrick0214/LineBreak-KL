import { WebMercatorViewport } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { Map as MapView, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Network } from "../engine/network";
import type { Day } from "../story/incident";
import type { Pillar } from "../story/moment";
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
  day: Day;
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
  const room = !panel ? 0 : frame.noticeMinute !== null ? frame.fly : frame.replay > 0 ? 1 - frame.replay : 1;
  const camera = cameraAt(day.story, { t: frame.t, fly: frame.fly, room, back: 0.9 * frame.reroute, ...size });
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
      const [x, top] = screen.project([...at, metres]);
      const [, base] = screen.project([...at, 0]);
      return [key, { x: x!, top: top!, base: base! }];
    }),
  );
  const put = (key: string) => ({ transform: `translate(${spot.get(key)!.x}px, ${spot.get(key)!.top}px)` });
  const hidden = crowdedLabels(live.peak.pillars, spot, size.width < 1500 || size.height < 850 ? 0.75 : 1);
  return (
    <div className="scene">
      <div ref={box} className="map" />
      {!day.mainStop.has("KJ15") && (
        <div className="anchor" style={{ ...put("city"), opacity: spot.get("city")!.x > size.width - (panel ? 500 : 90) ? 0 : 1 }}>
          <p className="city-label">KL Sentral</p>
        </div>
      )}
      <BreakLabel day={day} live={live} frame={frame} style={put("break")} />
      {live.peak.pillars.map((p) => {
        const text = picture.pillars.get(p.gate)!;
        const shown = text.people === null ? frame.dispatch : text.people > 0 ? frame.replay * (1 - frame.reroute) : p.turnback ? frame.trains : 0;
        return (
          <div key={p.gate} className="anchor" style={{ ...put(p.gate), opacity: hidden.has(p.gate) ? 0 : shown }}>
            <PillarLabel pillar={p} text={text} />
          </div>
        );
      })}
    </div>
  );
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** 中间小站的字如果会撞到折返站的字、断口的字或人柱，就先不显示。面板的表格里还是有。 */
function crowdedLabels(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number; base: number }>, scale: number): Set<string> {
  const box = (x: number, y: number, left: number, right: number, up: number, down: number): Box => ({
    left: x + left * scale, right: x + right * scale, top: y - up * scale, bottom: y + down * scale,
  });
  const mid = spot.get("break")!;
  const taken = [box(mid.x, mid.top, -70, 70, 0, 100)];
  for (const p of pillars) {
    const { x, top, base } = spot.get(p.gate)!;
    taken.push({ left: x - 24 * scale, right: x + 24 * scale, top, bottom: base });
    if (p.turnback) taken.push(box(x, top, -95, 95, 135, 0));
  }
  const hidden = new Set<string>();
  for (const p of pillars.filter((q) => !q.turnback).sort((a, b) => b.people - a.people)) {
    const { x, top } = spot.get(p.gate)!;
    const own = box(x, top, 28, 135, 0, 40);
    if (taken.some((o) => own.left < o.right && o.left < own.right && own.top < o.bottom && o.top < own.bottom)) hidden.add(p.gate);
    else taken.push(own);
  }
  return hidden;
}

function BreakLabel({ day: { shuttle, story }, live: { status }, frame, style }: Pick<Props, "day" | "live" | "frame"> & { style: { transform: string } }) {
  let text = "这一段断了";
  let more: string | null = null;
  let tone = "";
  let shown = frame.cut * (1 - frame.reroute);
  if (frame.noticeMinute !== null) {
    shown = status && ["slow", "split", "conflict"].includes(status.mode) ? 1 : 0;
    if (status?.mode === "slow") {
      tone = " slow";
      text = status.slow ? "人工驾驶，列车慢" : "";
    } else if (status?.mode === "conflict") {
      text = "断了，还是通了？";
      more = "两份官方说法不一样";
    } else more = "列车在两端掉头，只有巴士";
  } else if (frame.dispatch > 0) {
    if (story.warnings.length && !shuttle) text = "假设这一段一直断着";
    more = shuttle?.crosses ? `只有接驳列车和巴士，列车 ${shuttle.everyMin} 分钟一班` : "只有巴士";
  } else if (shuttle && frame.trains > 0) {
    more = shuttle.crosses ? `只有接驳列车，${shuttle.everyMin} 分钟一班` : "接驳列车到不了这里";
  }
  return (
    <div className="anchor" style={{ ...style, opacity: shown }}>
      <p className={`break-label${frame.dispatch > 0 ? " lower" : ""}${tone}`}>
        {text}
        {more && <span>{more}</span>}
      </p>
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
      {turnback && !onlyWaiting && people - waiting > 0.5 && <span className="waiting">还在等 {n(waiting)} 人</span>}
    </div>
  );
}
