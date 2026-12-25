import { MapboxOverlay } from "@deck.gl/mapbox";
import { Map as MapView, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Network } from "../engine/network";
import type { Day } from "../story/incident";
import type { Pillar } from "../story/moment";
import { busesOut, type Frame } from "../story/timeline";
import { basemap, keepOut, repaint } from "./basemap";
import { between, type Camera, CITY_LOOK, fitCamera, LOW_PITCH, NATION_LOOK, PENINSULA_TIPS, type Safe, type Size, viewportOf } from "./camera";
import type { Route } from "./geometry";
import { Figures } from "../ui/Figures";
import { buildScene, type Live, type PillarText } from "./layers";
import { type LineName, lineNames } from "./names";
import { openPack, PACKED } from "./pack";
import { lit, type Tone } from "./palette";
import { nearestTrack, segmentsOf } from "./pick";
import { type Stage, stageOf } from "./stage";

if (PACKED) openPack();
else setWorkerUrl(workerUrl);

/** 开场时慢慢转，画面才不会死：每秒几度 */
const DRIFT = 0.7;
/** 还没点断时没有柱子 */
const NO_STAGE: Stage = { points: [], tops: new Map(), metresPerPerson: 1, scale: 1 };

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
  /** 白天或夜晚的颜色 */
  tone: Tone;
  /** 文字和面板占掉哪里。open：右边有没有东西 */
  safe: (size: Size, open: 0 | 1) => Safe;
  /** 右边的东西开到几成：0 至 1 */
  room: number;
  /** 点选轨道时才有 */
  picking: { name: string | null; onPoint: (track: string | null) => void; onPick: (track: string) => void } | null;
  onReady: () => void;
}

export function Scene({ net, routes, day, live, frame, tone, safe, room, picking, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [view, setView] = useState<{ map: MapView; overlay: MapboxOverlay }>();
  const stage = useMemo(() => (day.closed.size ? stageOf(net, routes, day) : NO_STAGE), [net, routes, day]);
  const draw = useMemo(() => buildScene(net, routes, day, stage, tone), [net, routes, day, stage, tone]);
  const picture = useMemo(() => draw(frame, live), [draw, frame, live]);

  // 点选时镜头由用户拖动；点断后从那里飞过去
  const [dragged, setDragged] = useState<Camera>();
  const left = useRef<Camera>(undefined);
  const shots = useMemo(() => {
    const all = [...net.stations.values()].map((p): [number, number, number] => [p.lon, p.lat, 0]);
    const low = { pitch: LOW_PITCH, bearing: day.story.bearing };
    return ([0, 1] as const).map((open) => ({
      nation: fitCamera(PENINSULA_TIPS, NATION_LOOK, size, wideSafe(safe(size, open))),
      city: fitCamera(all, CITY_LOOK, size, wideSafe(safe(size, open))),
      close: stage.points.length ? fitCamera(stage.points, low, size, safe(size, open)) : null,
    }));
  }, [net, day, stage, size, safe]);
  const at = (which: "nation" | "city" | "close") => between(shots[0]![which] ?? shots[0]!.city, shots[1]![which] ?? shots[1]!.city, room);
  const city = at("city");
  const wide = { ...city, bearing: city.bearing + Math.min(frame.t, 15) * DRIFT };
  const close = at("close");
  const kl = between(at("nation"), picking ? city : (day.id === "X" && left.current) || wide, 1 - frame.far);
  const planned = picking ? kl : between(kl, { ...close, zoom: close.zoom - 0.9 * frame.reroute }, frame.fly);
  const camera = (picking && dragged) || planned;
  const firstCamera = useRef(camera);
  const painted = useRef(tone);

  useEffect(() => {
    const map = new MapView({
      container: box.current!,
      style: basemap(painted.current),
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

  useEffect(() => {
    if (!view || painted.current === tone) return;
    const { map } = view;
    const paint = () => {
      painted.current = tone;
      repaint(map, tone);
    };
    if (map.getSource("busy")) return paint();
    map.once("style.load", paint);
    return () => {
      map.off("style.load", paint);
    };
  }, [view, tone]);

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
    // 可以拉远到整个半岛，不会跑到别的国家去
    map.setMinZoom(5.4);
    map.setMaxBounds([[93, -3], [111, 11]]);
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
    const leave = () => handlers.current?.onPoint(null); // 滑鼠去了面板，地图就不用再指着
    map.on("mousemove", point);
    map.on("mouseout", leave);
    map.on("click", click);
    return () => {
      for (const m of moves) m.disable();
      map.off("move", follow);
      map.off("mousemove", point);
      map.off("mouseout", leave);
      map.off("click", click);
      map.setMaxBounds(null);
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
  /** 还在飞的时候，柱子和断口的字会挤成一团，所以到了才出现 */
  const landed = Math.min(1, Math.max(0, (frame.fly - 0.9) / 0.1));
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
  const { names, keep } = useMemo((): { names: LineName[]; keep: number[][] } => {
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
    const middleOf = (at: readonly [number, number]) => flat.project([...at])[0]!;
    // 断口的字也要避开
    const label = picture.anchors.find((a) => a.key === "break");
    if (label) {
      const [x, y] = flat.project(label.at) as [number, number];
      busy.push([x - 130, y, x + 130, y + 115 * small]);
    }
    // 名字也不要压在出事的线上
    for (const { path } of [...routes.values()].filter((l) => day.lines.includes(l.line))) {
      for (let m = 0; m < path.length; m += 150) {
        const [x, y] = flat.project(path.at(m)) as [number, number];
        busy.push([x - 4, y - 4, x + 4, y + 4]);
      }
    }
    const around = safe(size, settled);
    // 柱子会长高，字跟着柱顶走，所以整根都空出来
    const columns = live.peak.pillars.flatMap((p) => {
      const [x, y, metres] = stage.tops.get(p.gate)!;
      const [at, top] = flat.project([x, y, metres]) as [number, number];
      const [foot, base] = flat.project([x, y, 0]) as [number, number];
      const half = p.turnback ? 112 * small : 24 + widthOf(p.name);
      const column = [Math.min(at, foot) - half, top - (p.turnback ? 145 * small : 40), Math.max(at, foot) + half, base + 12];
      return p.turnback ? [column, [foot - 130, base, foot + 130, base + 40]] : [column];
    });
    busy.push(...columns);
    const names = lineNames([...routes.values()].filter((l) => !day.lines.includes(l.line)), look, size, around, busy, middle);
    // 底图的地名要让开的地方。用户自己拖地图时，画面上的位置会变，所以只避开路线的名字。
    const keep = names.map((n) => [...n.box]);
    if (stage.tops.size) {
      keep.push([0, 0, size.width, 64], [0, size.height - around.bottom * 0.75, size.width - around.right + 60, size.height]);
      if (label) keep.push([middleOf(label.at) - 150 * small, flat.project(label.at)[1]! - 12, middleOf(label.at) + 150 * small, flat.project(label.at)[1]! + 90]);
      keep.push(...columns);
    }
    return { names, keep };
    // 断口的位置每场固定，不用跟着每一格重算
  }, [shots, settled, size, stage, day, routes, safe, small]);
  const tracks = useMemo(() => [...routes.values()].flatMap(({ path }) => Array.from({ length: Math.ceil(path.length / 250) }, (_, i) => path.at(i * 250))), [routes]);
  useEffect(() => {
    if (!view) return;
    const { map } = view;
    const look = shots[settled]!.close ?? shots[settled]!.city;
    const flat = viewportOf(look, size);
    const tell = () => keepOut(map, [...net.stations.values()].map((s) => [s.lon, s.lat]), tracks, keep, live.peak.pillars.map((p) => p.name), (x, y) => flat.unproject([x, y]) as [number, number], look.zoom - 0.7);
    if (map.getSource("busy")) return tell();
    map.once("style.load", tell);
    return () => {
      map.off("style.load", tell);
    };
    // 站名每场固定，改人数时不用重来
  }, [view, keep, tracks]);
  /** 这个地方会不会碰到折返站的大数字 */
  const onLabel = (left: number, right: number, top: number, bottom: number) =>
    live.peak.pillars.some((p) => {
      const to = spot.get(p.gate)!;
      const x = to.x + (nudge.get(p.gate) ?? 0);
      return p.turnback && left < x + 100 * small && right > x - 100 * small && top < to.top - 24 && bottom > to.top - 125 * small;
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
      <div className="haze" style={{ opacity: picking ? 0.7 * (1 - frame.far) : frame.fly }} />
      {names.map(({ line, name, color, at }) => {
        const [x, y] = screen.project(at);
        return (
          <div key={line} className="anchor" style={{ transform: `translate(${x}px, ${y}px)`, opacity: picking ? 1 - frame.far : frame.fly ** 4 * (1 - 0.6 * frame.reroute) }}>
            <p className="line-name"><i style={{ background: `rgb(${lit(color, tone).join()})` }} />{name}</p>
          </div>
        );
      })}
      {!day.mainStop.has("KJ15") && (
        <div className="anchor" style={{ ...put("city"), opacity: frame.fly > 0.6 || spot.get("city")!.x > size.width - safe(size, settled).right + 40 || spot.get("city")!.top < 80 || frame.far > 0.02 || nearLabel(spot.get("city")!, live.peak.pillars, spot, small) || onPillar(spot.get("city")!.x, spot.get("city")!.x + 100, spot.get("city")!.top + 12) ? 0 : 1 }}>
          <p className="city-label">KL Sentral</p>
        </div>
      )}
      {spot.has("break") && <BreakLabel day={day} live={live} frame={frame} landed={landed} style={put("break")} />}
      {picking?.name && spot.has("preview") && (
        <div className="anchor" style={put("preview")}>
          <p className="pointed">{picking.name}</p>
        </div>
      )}
      {live.peak.pillars.map((p) => {
        const text = picture.pillars.get(p.gate)!;
        const shown = text.people === null ? frame.dispatch : text.people > 0 ? frame.replay * (1 - frame.reroute) : p.turnback ? frame.trains : 0;
        return (
          <div key={p.gate} className="anchor" style={{ ...put(p.gate), opacity: p.turnback || sides.has(p.gate) ? shown * landed : 0 }}>
            {p.turnback && <i className="leader" style={{ left: -(nudge.get(p.gate) ?? 0) }} />}
            <PillarLabel pillar={p} text={text} side={sides.get(p.gate)} />
          </div>
        );
      })}
      {day.turnbacks.filter((g) => spot.has(`${g} base`)).map((g) => {
        const { x, top } = spot.get(`${g} base`)!;
        return (
          <div key={`${g} turn`} className="anchor" style={{ transform: `translate(${x}px, ${top}px)`, opacity: Math.max(frame.trains, frame.dispatch) * (1 - frame.reroute) * landed }}>
            <p className={x < middleX ? "turn-mark left" : "turn-mark"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V9a5 5 0 0 1 10 0v7m-4-3 4 4 4-4" /></svg>
              {!onLabel(x < middleX ? x - 110 : x + 30, x < middleX ? x - 30 : x + 110, top + 13, top + 26) && <span>Turnback</span>}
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

/** 站名写在哪里：离柱顶几格，往哪边排 */
interface NameSpot {
  dx: number;
  dy: number;
  align: "center" | "left" | "right";
}

/** 站名在画面上有多宽。跟 style.css 的 .pillar-name 用一样的字。 */
const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null = null;
function widthOf(name: string): number {
  let wide = widths.get(name);
  if (wide === undefined) {
    pen ??= document.createElement("canvas").getContext("2d")!;
    pen.font = '11px "IBM Plex Sans Variable"';
    widths.set(name, (wide = pen.measureText(name).width + 4));
  }
  return wide;
}

/** 中间小站的名字：先试柱顶，再试旁边（从柱顶往下）、柱顶高一行、柱脚下面。都会撞到别的字或柱子，才不显示。 */
function smallNames(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number; base: number; foot: number }>, scale: number): Map<string, NameSpot> {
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
    // 每根小柱子的正上方只能写自己的名字，不然会认错站
    if (!p.turnback) taken.push({ left: x - 16 * scale, right: x + 16 * scale, top: top - 34, bottom: top, of: p.gate });
    if (p.turnback) taken.push({ left: x - 105 * scale, right: x + 105 * scale, top: top - 140 * scale, bottom: top });
  }
  const out = new Map<string, NameSpot>();
  for (const p of pillars.filter((q) => !q.turnback).sort((a, b) => b.people - a.people)) {
    const { x, top, base, foot } = spot.get(p.gate)!;
    const wide = widthOf(p.name);
    const beside = 21;
    const line = 14; // 跟 style.css 的 .pillar-name 一样高
    const over = (up: number): NameSpot => ({ dx: 0, dy: -up - line, align: "center" });
    // 手机上放旁边会像是别根柱子的名字，所以只放柱顶
    const near = scale < 0.6 ? [] : [0, 0.5, 0.9].flatMap((down): NameSpot[] => {
      const [dx, dy] = [(foot - x) * down, (base - top) * down - line / 2];
      return [{ dx: dx + beside, dy, align: "left" }, { dx: dx - beside, dy, align: "right" }];
    });
    const under: NameSpot[] = scale < 0.6 ? [] : [{ dx: foot - x, dy: base - top + 15, align: "center" }];
    const boxOf = ({ dx, dy, align }: NameSpot): Box => {
      const left = x + dx - (align === "center" ? wide / 2 : align === "left" ? 0 : wide);
      return { left, right: left + wide, top: top + dy - 2, bottom: top + dy + line + 1 };
    };
    const free = [over(10), ...near.slice(0, 2), over(24), ...near.slice(2), ...under].find((to) => {
      const own = boxOf(to);
      return !taken.some((o) => o.of !== p.gate && own.left < o.right && o.left < own.right && own.top < o.bottom && o.top < own.bottom);
    });
    if (!free) continue;
    out.set(p.gate, free);
    taken.push(boxOf(free));
  }
  return out;
}

function BreakLabel({ day: { shuttle, story }, live: { status, trainEveryMin, plan }, frame, landed, style }: Pick<Props, "day" | "live" | "frame"> & { landed: number; style: { transform: string } }) {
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
    more = shuttle?.crosses && trainEveryMin !== null ? `Shuttle train every ${trainEveryMin} min${busesOut(plan, frame.busMinute) > 0 ? ", plus buses" : ""}` : "Buses only";
  } else if (shuttle && trainEveryMin !== null && frame.trains > 0) {
    more = shuttle.crosses ? `Shuttle train every ${trainEveryMin} min` : "No shuttle train reaches here";
  }
  return (
    <div className="anchor" style={{ ...style, opacity: shown * landed }}>
      <p className={`break-label${frame.dispatch > 0 ? " lower" : ""}${tone}`}>
        {text}
        {more && <span>{more}</span>}
      </p>
    </div>
  );
}

function PillarLabel({ pillar: { name, turnback }, text: { people, waiting }, side }: { pillar: Pillar; text: PillarText; side?: NameSpot }) {
  // 中间的小站只写站名，人数在面板的表格里
  if (!turnback) {
    const { dx, dy, align } = side ?? { dx: 0, dy: 0, align: "center" };
    return <p className="pillar-name" style={{ left: dx, top: dy, transform: `translateX(${{ center: -50, left: 0, right: -100 }[align]}%)` }}>{name}</p>;
  }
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
