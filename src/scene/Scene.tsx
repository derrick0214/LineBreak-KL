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
import { buildScene, type Live, PLACES, type PillarText } from "./layers";
import { type LineName, lineNames, placeNames } from "./names";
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
      const [foot, base] = screen.project([...at, 0]);
      return [key, { x: x!, top: top!, base: base!, foot: foot! }];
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
  const sides = smallNames(live.peak.pillars, spot, small);

  // 路线的名字只算一次，用镜头停下来的位置，才不会一直跳
  const { names, places } = useMemo((): { names: LineName[]; places: string[] } => {
    const view = shots[settled]!;
    const look = view.close ?? view.city;
    const flat = viewportOf(look, size);
    const busy = stage.points.flatMap(([lng, lat, metres]) => {
      const [x, y] = flat.project([lng, lat, metres]) as [number, number];
      const [, ground] = flat.project([lng, lat, 0]) as [number, number];
      if (metres === 0) return [[x - 24, y - 16, x + 24, y + 40 * small]];
      return [[x - 155 * small, y - 150 * small, x + 155 * small, y + 20], [x - 40 * small, y, x + 40 * small, ground + 44]];
    });
    const middle = flat.project(look.center) as [number, number];
    // 断口的字也要避开
    const label = picture.anchors.find((a) => a.key === "break");
    if (label) {
      const [x, y] = flat.project(label.at) as [number, number];
      busy.push([x - 130, y, x + 130, y + 115 * small]);
    }
    const spots = PLACES.map((p) => ({ ...p, at: picture.anchors.find((a) => a.key === p.key)!.at }));
    // 名字也不要压在出事的线上
    for (const { path } of [...routes.values()].filter((l) => day.lines.includes(l.line))) {
      for (let m = 0; m < path.length; m += 150) {
        const [x, y] = flat.project(path.at(m)) as [number, number];
        busy.push([x - 4, y - 4, x + 4, y + 4]);
      }
    }
    const { shown, boxes } = stage.points.length ? placeNames(spots, look, size, safe(size, settled), []) : { shown: [], boxes: [] };
    busy.push(...boxes);
    const names = lineNames([...routes.values()].filter((l) => !day.lines.includes(l.line)), look, size, safe(size, settled), busy, middle);
    return { names, places: shown.map((p) => p.key) };
    // 断口的位置每场固定，不用跟着每一格重算
  }, [shots, settled, size, stage, day, routes, safe, small]);
  // 远处地名看大数字现在的位置，因为面板一改，柱子会变高变矮
  const clear = (key: string) => {
    const at = spot.get(key)!;
    return !onLabel(at.x - 50, at.x + 50, at.top - 10, at.top + 22) && !onPillar(at.x - 50, at.x + 50, at.top + 10);
  };
  /** 这个地方会不会碰到折返站的大数字 */
  const onLabel = (left: number, right: number, top: number, bottom: number) =>
    live.peak.pillars.some((p) => {
      const to = spot.get(p.gate)!;
      const x = to.x + (nudge.get(p.gate) ?? 0);
      return p.turnback && left < x + 115 * small && right > x - 115 * small && top < to.top - 20 && bottom > to.top - 135 * small;
    });
  /** 会不会碰到柱子 */
  const onPillar = (left: number, right: number, y: number) => live.peak.pillars.some((p) => {
    const to = spot.get(p.gate)!;
    return left < to.x + 24 && right > to.x - 24 && y > to.top - 10 && y < to.base + 10;
  });
  const middleX = spot.get("break")?.x ?? size.width / 2;

  return (
    <div className="scene">
      <div ref={box} className="map" />
      <div className="haze" style={{ opacity: picking ? 0 : frame.fly }} />
      {PLACES.filter((p) => places.includes(p.key)).map((p) => (
        <div key={p.key} className="anchor" style={{ ...put(p.key), opacity: picking || !clear(p.key) ? 0 : frame.fly ** 4 }}>
          <p className={`far-place ${p.key}`}>{p.name}</p>
        </div>
      ))}
      {names.map(({ line, name, color, at }) => {
        const [x, y] = screen.project(at);
        return (
          <div key={line} className="anchor" style={{ transform: `translate(${x}px, ${y}px)`, opacity: picking ? 1 : frame.fly ** 4 * (1 - 0.6 * frame.reroute) }}>
            <p className="line-name"><i style={{ background: color }} />{name}</p>
          </div>
        );
      })}
      {!day.mainStop.has("KJ15") && (
        <div className="anchor" style={{ ...put("city"), opacity: spot.get("city")!.x > size.width - safe(size, settled).right + 40 || spot.get("city")!.top < 80 || nearLabel(spot.get("city")!, live.peak.pillars, spot, small) || onPillar(spot.get("city")!.x, spot.get("city")!.x + 100, spot.get("city")!.top + 12) ? 0 : 1 }}>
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
          <div key={p.gate} className="anchor" style={{ ...put(p.gate), opacity: p.turnback || sides.has(p.gate) ? shown : 0 }}>
            {p.turnback && <i className="leader" style={{ left: -(nudge.get(p.gate) ?? 0) }} />}
            <PillarLabel pillar={p} text={text} side={sides.get(p.gate)} />
          </div>
        );
      })}
      {day.turnbacks.filter((g) => spot.has(`${g} base`)).map((g) => {
        const { x, top } = spot.get(`${g} base`)!;
        return (
          <div key={`${g} turn`} className="anchor" style={{ transform: `translate(${x}px, ${top}px)`, opacity: Math.max(frame.trains, frame.dispatch) * (1 - frame.reroute) }}>
            <p className={x < middleX ? "turn-mark left" : "turn-mark"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V9a5 5 0 0 1 10 0v7m-4-3 4 4 4-4" /></svg>
              {!onLabel(x < middleX ? x - 130 : x, x < middleX ? x : x + 130, top + 6, top + 36) && <span>Turnback</span>}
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

type Side = "above" | "right" | "left";

/** 中间小站的名字：先试柱顶，再试右边、左边。都会撞到别的字或柱子，才不显示。 */
function smallNames(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number; base: number; foot: number }>, scale: number): Map<string, Side> {
  const mid = spot.get("break");
  const taken: (Box & { of?: string })[] = mid ? [{ left: mid.x - 135 * scale, right: mid.x + 135 * scale, top: mid.top + 24, bottom: mid.top + 110 * scale }] : [];
  for (const p of pillars) {
    const { x, top, base, foot } = spot.get(p.gate)!;
    // 画面边上的柱子看起来是斜的，所以一截一截地占位
    for (let i = 0; i < 8; i++) {
      const [a, b] = [i / 8, (i + 1) / 8].map((f) => x + (foot - x) * f) as [number, number];
      const up = base - top;
      taken.push({ left: Math.min(a, b) - 19 * scale, right: Math.max(a, b) + 19 * scale, top: top - 4 + (up * i) / 8, bottom: top + (up * (i + 1)) / 8, of: p.gate });
    }
    // 「TURNBACK」在柱脚的外侧
    if (p.turnback) taken.push(foot < (mid?.x ?? 0) ? { left: foot - 130, right: foot, top: base + 4, bottom: base + 38 } : { left: foot, right: foot + 130, top: base + 4, bottom: base + 38 });
    if (p.turnback) taken.push({ left: x - 105 * scale, right: x + 105 * scale, top: top - 140 * scale, bottom: top });
  }
  const out = new Map<string, Side>();
  for (const p of pillars.filter((q) => !q.turnback).sort((a, b) => b.people - a.people)) {
    const { x, top } = spot.get(p.gate)!;
    const wide = p.name.length * 5.6 + 4;
    const beside = 21; // 跟 style.css 的 .pillar-name 一样
    const all: [Side, Box][] = [
      ["above", { left: x - wide / 2, right: x + wide / 2, top: top - 26, bottom: top - 9 }],
      ["right", { left: x + beside, right: x + beside + wide, top: top - 8, bottom: top + 9 }],
      ["left", { left: x - beside - wide, right: x - beside, top: top - 8, bottom: top + 9 }],
    ];
    // 手机上放旁边会像是别根柱子的名字，所以只放柱顶
    const tries = scale < 0.6 ? all.slice(0, 1) : all;
    const free = tries.find(([, own]) => !taken.some((o) => o.of !== p.gate && own.left < o.right && o.left < own.right && own.top < o.bottom && o.top < own.bottom));
    if (!free) continue;
    out.set(p.gate, free[0]);
    taken.push(free[1]);
  }
  return out;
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

function PillarLabel({ pillar: { name, turnback }, text: { people, waiting }, side }: { pillar: Pillar; text: PillarText; side?: Side }) {
  // 中间的小站只写站名，人数在面板的表格里
  if (!turnback) return <p className={`pillar-name ${side ?? "above"}`}>{name}</p>;
  const n = (x: number) => Math.round(x).toLocaleString("en-US");
  const onlyWaiting = people === null;
  return (
    <div className="pillar-label turnback">
      {(onlyWaiting || people > 0) && (
        <strong className={onlyWaiting ? (Math.round(waiting) > 0 ? "still" : "still nobody") : undefined}>
          <Figures>{n(people ?? waiting)}</Figures>
          <small>{onlyWaiting ? "waiting" : "people"}</small>
        </strong>
      )}
      <span className="station">{name}</span>
      {!onlyWaiting && people - waiting > 0.5 && <span className="waiting">{n(waiting)} still waiting</span>}
    </div>
  );
}
