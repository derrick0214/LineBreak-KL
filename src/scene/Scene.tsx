import { MapboxOverlay } from "@deck.gl/mapbox";
import { Map as MapView, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Network } from "../engine/network";
import type { Day } from "../story/incident";
import type { Pillar } from "../story/moment";
import type { Frame } from "../story/timeline";
import { basemap } from "./basemap";
import { between, type Camera, CITY_LOOK, fitCamera, LOW_PITCH, type Safe, type Size, viewportOf } from "./camera";
import type { Route } from "./geometry";
import { Figures } from "../ui/Figures";
import { buildScene, type Live, type PillarText } from "./layers";
import { type LineName, lineNames } from "./names";
import { openPack, PACKED } from "./pack";
import { nearestTrack, segmentsOf } from "./pick";
import { type Stage, stageOf } from "./stage";

if (PACKED) openPack();
else setWorkerUrl(workerUrl);

/** 开场时慢慢转，画面才不会死：每秒几度 */
const DRIFT = 0.7;
/** 还没点断时没有柱子 */
const NO_STAGE: Stage = { points: [], metresPerPerson: 1, scale: 1 };

/** 看整个 KL 时没有柱子和大数字，所以可以画得更满 */
const wideSafe = (s: Safe): Safe => ({ ...s, top: Math.min(s.top, 100), bottom: s.bottom * 0.62 });

/** 底图太慢时，几毫秒后照样开始 */
const PATIENCE = 4000;

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  day: Day;
  live: Live;
  frame: Frame;
  /** 文字和面板占掉哪里。open：右边有没有东西 */
  safe: (size: Size, open: 0 | 1) => Safe;
  /** 右边的东西开到几成：0 至 1 */
  room: number;
  /** 点选轨道时才有 */
  picking: { name: string | null; onPoint: (track: string | null) => void; onPick: (track: string) => void } | null;
  onReady: () => void;
}

export function Scene({ net, routes, day, live, frame, safe, room, picking, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [view, setView] = useState<{ map: MapView; overlay: MapboxOverlay }>();
  const stage = useMemo(() => (day.closed.size ? stageOf(net, routes, day) : NO_STAGE), [net, routes, day]);
  const draw = useMemo(() => buildScene(net, routes, day, stage), [net, routes, day, stage]);
  const picture = useMemo(() => draw(frame, live), [draw, frame, live]);

  // 点选时镜头由用户拖动；点断后从那里飞过去
  const [dragged, setDragged] = useState<Camera>();
  const left = useRef<Camera>(undefined);
  const shots = useMemo(() => {
    const all = [...net.stations.values()].map((p): [number, number, number] => [p.lon, p.lat, 0]);
    const low = { pitch: LOW_PITCH, bearing: day.story.bearing };
    return ([0, 1] as const).map((open) => ({
      city: fitCamera(all, CITY_LOOK, size, wideSafe(safe(size, open))),
      close: stage.points.length ? fitCamera(stage.points, low, size, safe(size, open)) : null,
    }));
  }, [net, day, stage, size, safe]);
  const at = (which: "city" | "close") => between(shots[0]![which] ?? shots[0]!.city, shots[1]![which] ?? shots[1]!.city, room);
  const city = at("city");
  const wide = { ...city, bearing: city.bearing + Math.min(frame.t, 15) * DRIFT };
  const close = at("close");
  const planned = picking ? city : between((day.id === "X" && left.current) || wide, { ...close, zoom: close.zoom - 0.9 * frame.reroute }, frame.fly);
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
      const now = viewportOf({ center: [lng, lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }, { width, height });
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

  const screen = viewportOf(camera, size);
  const spot = new Map(
    picture.anchors.map(({ key, at, metres }) => {
      const [x, top] = screen.project([...at, metres]);
      const [, base] = screen.project([...at, 0]);
      return [key, { x: x!, top: top!, base: base! }];
    }),
  );
  const settled = room > 0.5 ? 1 : 0;
  const small = size.width < 700 ? 0.55 : size.width < 1500 || size.height < 850 ? 0.75 : 1;
  const nudge = spreadLabels(live.peak.pillars, spot, 225 * small, 112 * small);
  // 大数字不能跑出画面
  const half = (size.width < 700 ? 84 : 112 * small) + 6;
  const farRight = size.width - (safe(size, settled).right - safe(size, 0).right) - half;
  for (const p of live.peak.pillars) {
    if (!p.turnback) continue;
    const x = spot.get(p.gate)!.x + (nudge.get(p.gate) ?? 0);
    if (frame.fly === 1) nudge.set(p.gate, (nudge.get(p.gate) ?? 0) + Math.max(half, Math.min(farRight, x)) - x);
  }
  const put = (key: string) => ({ transform: `translate(${spot.get(key)!.x + (nudge.get(key) ?? 0)}px, ${spot.get(key)!.top}px)` });
  const hidden = crowdedLabels(live.peak.pillars, spot, small);

  // 路线的名字只算一次，用镜头停下来的位置，才不会一直跳
  const names = useMemo((): LineName[] => {
    const view = shots[settled]!;
    const look = view.close ?? view.city;
    const flat = viewportOf(look, size);
    const busy = stage.points.map(([lng, lat, metres]) => {
      const [x, y] = flat.project([lng, lat, metres]) as [number, number];
      const [, ground] = flat.project([lng, lat, 0]) as [number, number];
      return metres > 0 ? [x - 115 * small, y - 130 * small, x + 115 * small, ground + 44] : [x - 24, y - 16, x + 24, y + 40 * small];
    });
    const middle = flat.project(look.center) as [number, number];
    // 断口的字也要避开
    const label = picture.anchors.find((a) => a.key === "break");
    if (label) {
      const [x, y] = flat.project(label.at) as [number, number];
      busy.push([x - 130, y, x + 130, y + 115 * small]);
    }
    return lineNames([...routes.values()].filter((l) => !day.lines.includes(l.line)), look, size, safe(size, settled), busy, middle);
    // 断口的位置每场固定，不用跟着每一格重算
  }, [shots, settled, size, stage, day, routes, safe, small]);
  const middleX = spot.get("break")?.x ?? size.width / 2;

  return (
    <div className="scene">
      <div ref={box} className="map" />
      {names.map(({ line, name, color, at }) => {
        const [x, y] = screen.project(at);
        return (
          <div key={line} className="anchor" style={{ transform: `translate(${x}px, ${y}px)`, opacity: picking ? 1 : frame.fly ** 4 * (1 - 0.6 * frame.reroute) }}>
            <p className="line-name"><i style={{ background: color }} />{name}</p>
          </div>
        );
      })}
      {!day.mainStop.has("KJ15") && (
        <div className="anchor" style={{ ...put("city"), opacity: spot.get("city")!.x > size.width - safe(size, settled).right + 40 || spot.get("city")!.top < 80 || nearLabel(spot.get("city")!, live.peak.pillars, spot, small) ? 0 : 1 }}>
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
      {day.turnbacks.filter((g) => spot.has(`${g} base`)).map((g) => {
        const { x, top } = spot.get(`${g} base`)!;
        return (
          <div key={`${g} turn`} className="anchor" style={{ transform: `translate(${x}px, ${top}px)`, opacity: Math.max(frame.trains, frame.dispatch) * (1 - frame.reroute) }}>
            <p className={x < middleX ? "turn-mark left" : "turn-mark"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V9a5 5 0 0 1 10 0v7m-4-3 4 4 4-4" /></svg>
              <span>Turnback</span>
            </p>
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

/** 会不会撞到柱子顶的大数字 */
function nearLabel({ x, top }: { x: number; top: number }, pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number }>, scale: number): boolean {
  return pillars.some((p) => {
    const at = spot.get(p.gate)!;
    return p.turnback && x + 110 > at.x - 115 * scale && x < at.x + 115 * scale && top + 26 > at.top - 140 * scale && top < at.top + 10;
  });
}

/** 两个折返站靠得太近时，把大数字往两边推开几格 */
function spreadLabels(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number; base: number }>, gap: number, half: number): Map<string, number> {
  const big = pillars.filter((p) => p.turnback).map((p) => ({ gate: p.gate, ...spot.get(p.gate)! })).sort((a, b) => a.x - b.x);
  const out = new Map<string, number>();
  for (let i = 0; i + 1 < big.length; i++) {
    const [a, b] = [big[i]!, big[i + 1]!];
    const short = gap - (b.x - a.x);
    if (short <= 0 || Math.abs(a.top - b.top) > gap / 2) continue;
    out.set(a.gate, (out.get(a.gate) ?? 0) - short / 2);
    out.set(b.gate, (out.get(b.gate) ?? 0) + short / 2);
  }
  // 也不要压在别的柱子上
  for (const p of big) {
    for (const q of pillars) {
      if (q.gate === p.gate) continue;
      const other = spot.get(q.gate)!;
      const at = p.x + (out.get(p.gate) ?? 0);
      const overlap = half + 24 - Math.abs(at - other.x);
      if (overlap > 0 && overlap < half && other.top < p.top && other.base > p.top - gap / 2) out.set(p.gate, (out.get(p.gate) ?? 0) + Math.sign(at - other.x) * overlap);
    }
  }
  return out;
}

/** 中间小站的字如果会撞到折返站的字、断口的字或人柱，就先不显示。面板的表格里还是有。 */
function crowdedLabels(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number; base: number }>, scale: number): Set<string> {
  const box = (x: number, y: number, left: number, right: number, up: number, down: number): Box => ({
    left: x + left * scale, right: x + right * scale, top: y - up * scale, bottom: y + down * scale,
  });
  const mid = spot.get("break");
  const taken = mid ? [box(mid.x, mid.top, -135, 135, 0, 110)] : [];
  for (const p of pillars) {
    const { x, top, base } = spot.get(p.gate)!;
    taken.push({ left: x - 24 * scale, right: x + 24 * scale, top, bottom: base });
    if (p.turnback) taken.push(box(x, top, -95, 95, 135, 0), box(x, base, -130, 130, -8, 38));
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
  let text = "Line cut here";
  let more: string | null = null;
  let tone = "";
  let shown = frame.cut * (1 - frame.reroute);
  if (frame.noticeMinute !== null) {
    shown = status && ["slow", "split", "conflict"].includes(status.mode) ? 1 : 0;
    if (status?.mode === "slow") {
      tone = " slow";
      text = status.slow ? "Driven manually, slow" : "";
    } else if (status?.mode === "conflict") {
      text = "Cut, or running?";
      more = "Two official accounts disagree";
    } else more = "Trains turn back at both ends, buses only";
  } else if (frame.dispatch > 0) {
    if (story.disputed) text = "Assumed still cut";
    more = shuttle?.crosses && trainEveryMin !== null ? `Shuttle train every ${trainEveryMin} min, plus buses` : "Buses only";
  } else if (shuttle && trainEveryMin !== null && frame.trains > 0) {
    more = shuttle.crosses ? `Shuttle train every ${trainEveryMin} min` : "No shuttle train reaches here";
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
          <Figures>{n(people ?? waiting)}</Figures>
          <small>{onlyWaiting ? "waiting" : "people"}</small>
        </strong>
      )}
      <span className="station">{name}</span>
      {turnback && !onlyWaiting && people - waiting > 0.5 && <span className="waiting">{n(waiting)} still waiting</span>}
    </div>
  );
}
