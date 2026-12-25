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
import { type Camera, cameraAt } from "./camera";
import type { Route } from "./geometry";
import { buildScene, type Live, type PillarText } from "./layers";
import { openPack, PACKED } from "./pack";
import { nearestTrack, segmentsOf } from "./pick";

if (PACKED) openPack();
else setWorkerUrl(workerUrl);

/** 底图太慢时，几毫秒后照样开始 */
const PATIENCE = 4000;

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  day: Day;
  live: Live;
  frame: Frame;
  /** 右边的面板开着，画面要让开几成：0 至 1 */
  room: number;
  /** 点选轨道时才有 */
  picking: { name: string | null; onPoint: (track: string | null) => void; onPick: (track: string) => void } | null;
  onReady: () => void;
}

export function Scene({ net, routes, day, live, frame, room, picking, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [view, setView] = useState<{ map: MapView; overlay: MapboxOverlay }>();
  const draw = useMemo(() => buildScene(net, routes, day), [net, routes, day]);
  const picture = useMemo(() => draw(frame, live), [draw, frame, live]);

  // 点选时镜头由用户拖动；点断后从那里飞过去
  const [dragged, setDragged] = useState<Camera>();
  const left = useRef<Camera>(undefined);
  const planned = picking
    ? cameraAt(day.story, { t: 0, fly: 1, room, back: 0, ...size })
    : cameraAt(day.story, { t: frame.t, fly: frame.fly, room, back: 0.9 * frame.reroute, ...size, from: day.id === "X" ? left.current : undefined });
  const camera = (picking && dragged) || planned;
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
    // 录像时要等街道画完才拍下一格
    map.on("render", () => (map.getContainer().dataset.settled = String(map.areTilesLoaded())));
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

  const pickMode = picking !== null;
  const handlers = useRef(picking);
  const segments = useMemo(() => (pickMode ? segmentsOf(net, routes) : []), [pickMode, net, routes]);
  useLayoutEffect(() => {
    handlers.current = picking;
    if (picking) left.current = camera;
  });
  useEffect(() => {
    if (!view || !pickMode) return;
    const { map } = view;
    const moves = [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.doubleClickZoom];
    for (const m of moves) m.enable();
    map.setMinZoom(9.5);
    const follow = (e: { originalEvent?: unknown }) => {
      if (!e.originalEvent && !map.isZooming() && !map.isMoving()) return; // 程序自己移的不算
      const { lng, lat } = map.getCenter();
      setDragged({ center: [lng, lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
    };
    map.on("move", follow);
    const trackAt = ({ x, y }: { x: number; y: number }) => {
      const { lng, lat } = map.getCenter();
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      const now = new WebMercatorViewport({ width, height, longitude: lng, latitude: lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
      return nearestTrack(segments, (at) => now.project(at), x, y);
    };
    const cursor = map.getCanvas().style;
    const point = (e: { point: { x: number; y: number } }) => {
      if (map.isMoving()) return;
      const track = trackAt(e.point);
      cursor.cursor = track ? "pointer" : "grab";
      handlers.current?.onPoint(track);
    };
    const click = (e: { point: { x: number; y: number } }) => {
      const track = trackAt(e.point);
      if (track) handlers.current?.onPick(track);
    };
    map.on("mousemove", point);
    map.on("click", click);
    return () => {
      for (const m of moves) m.disable();
      map.off("move", follow);
      map.off("mousemove", point);
      map.off("click", click);
      cursor.cursor = "";
      setDragged(undefined);
    };
  }, [view, pickMode, segments]);

  useLayoutEffect(() => {
    if (!view) return;
    if (!(picking && dragged)) view.map.jumpTo(camera);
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
  const small = size.width < 700 ? 0.55 : size.width < 1500 || size.height < 850 ? 0.75 : 1;
  const nudge = spreadLabels(live.peak.pillars, spot, 225 * small);
  const put = (key: string) => ({ transform: `translate(${spot.get(key)!.x + (nudge.get(key) ?? 0)}px, ${spot.get(key)!.top}px)` });
  const hidden = crowdedLabels(live.peak.pillars, spot, small);
  return (
    <div className="scene">
      <div ref={box} className="map" />
      {!day.mainStop.has("KJ15") && (
        <div className="anchor" style={{ ...put("city"), opacity: spot.get("city")!.x > size.width - (room > 0 ? 500 : 90) ? 0 : 1 }}>
          <p className="city-label">KL Sentral</p>
        </div>
      )}
      {spot.has("break") && <BreakLabel day={day} live={live} frame={frame} style={put("break")} />}
      {picking?.name && spot.has("preview") && (
        <div className="anchor" style={put("preview")}>
          <p className="pointed">{picking.name}</p>
        </div>
      )}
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

/** 两个折返站靠得太近时，把大数字往两边推开几格 */
function spreadLabels(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number }>, gap: number): Map<string, number> {
  const big = pillars.filter((p) => p.turnback).map((p) => ({ gate: p.gate, ...spot.get(p.gate)! })).sort((a, b) => a.x - b.x);
  const out = new Map<string, number>();
  for (let i = 0; i + 1 < big.length; i++) {
    const [a, b] = [big[i]!, big[i + 1]!];
    const short = gap - (b.x - a.x);
    if (short <= 0 || Math.abs(a.top - b.top) > gap / 2) continue;
    out.set(a.gate, (out.get(a.gate) ?? 0) - short / 2);
    out.set(b.gate, (out.get(b.gate) ?? 0) + short / 2);
  }
  return out;
}

/** 中间小站的字如果会撞到折返站的字、断口的字或人柱，就先不显示。面板的表格里还是有。 */
function crowdedLabels(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number; base: number }>, scale: number): Set<string> {
  const box = (x: number, y: number, left: number, right: number, up: number, down: number): Box => ({
    left: x + left * scale, right: x + right * scale, top: y - up * scale, bottom: y + down * scale,
  });
  const mid = spot.get("break");
  const taken = mid ? [box(mid.x, mid.top, -70, 70, 0, 100)] : [];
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

function BreakLabel({ day: { shuttle, story }, live: { status, trainEveryMin }, frame, style }: Pick<Props, "day" | "live" | "frame"> & { style: { transform: string } }) {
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
    if (story.disputed) text = "假设这一段一直断着";
    more = shuttle?.crosses && trainEveryMin !== null ? `只有接驳列车和巴士，列车 ${trainEveryMin} 分钟一班` : "只有巴士";
  } else if (shuttle && trainEveryMin !== null && frame.trains > 0) {
    more = shuttle.crosses ? `只有接驳列车，${trainEveryMin} 分钟一班` : "接驳列车到不了这里";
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
