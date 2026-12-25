import { MapboxOverlay } from "@deck.gl/mapbox";
import { Map as MapView, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Network } from "../engine/network";
import type { Day } from "../story/incident";
import type { Pillar } from "../story/moment";
import { busesOut, type Frame } from "../story/timeline";
import { basemap, keepOut, repaint, showSkyline } from "./basemap";
import { between, type Camera, CITY_LOOK, fitCamera, LOW_PITCH, NATION_LOOK, PENINSULA_TIPS, type Safe, type Size, viewportOf } from "./camera";
import { type Lights, loadLights, overKl, timesReal } from "./city";
import type { Route } from "./geometry";
import { Figures } from "../ui/Figures";
import { MINUTES_PER_SECOND } from "../ui/useMotion";
import { touch } from "../ui/words";
import { buildScene, type Live, type PillarText } from "./layers";
import { type LineName, lineNames } from "./names";
import { openPack, PACKED } from "./pack";
import { lit, type Tone } from "./palette";
import { nearestTrack, segmentsOf } from "./pick";
import { type Stage, stageOf } from "./stage";

if (PACKED) openPack();
else setWorkerUrl(workerUrl);

/** Turn slowly at the start so the picture feels alive: degrees per second */
const DRIFT = 0.7;
/** Over KL, before anything is cut: degrees per minute of the slow clock, about one and a half per second */
const ORBIT = 1.05;
/** Hold still this many milliseconds after the mouse or a finger did something */
const REST = 5000;
/** Zoomed out further than this, turning would only make you dizzy */
const LOW_ENOUGH = 13;
/** Slower than this many milliseconds per picture while turning: draw less */
const TOO_SLOW = 60;
/** On narrow screens the opening shows all of KL instead */
const WIDE = 900;
/** The cutting page opens on the stations east and north of here */
const WEST = 101.56;
const SOUTH = 3.05;
/** The city-centre towers. Line names try not to cover them */
const TOWERS = [[101.68, 3.13], [101.725, 3.13], [101.68, 3.165], [101.725, 3.165]] as const;
/** No columns before anything is cut */
const NO_STAGE: Stage = { points: [], tops: new Map(), metresPerPerson: 1, scale: 1 };

/** Without columns or big numbers, the view of all KL can fill more of the screen */
const wideSafe = (s: Safe): Safe => ({ ...s, top: Math.min(s.top, 100), bottom: s.bottom * 0.62 });

/** Start anyway if the base map takes longer than this many milliseconds */
const PATIENCE = 4000;

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  day: Day;
  live: Live;
  frame: Frame;
  /** Day or night colours */
  tone: Tone;
  /** What the text and the panel cover. open: whether something is on the right */
  safe: (size: Size, open: 0 | 1) => Safe;
  /** How far the right side has opened: 0 to 1 */
  room: number;
  /** Only while choosing a track */
  picking: { name: string | null; onPoint: (track: string | null) => void; onPick: (track: string) => void } | null;
  onReady: () => void;
}

export function Scene({ net, routes, day, live, frame, tone, safe, room, picking, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [view, setView] = useState<{ map: MapView; overlay: MapboxOverlay; among: MapboxOverlay }>();
  const [lights, setLights] = useState<Lights | null>(null);
  const stage = useMemo(() => (day.closed.size ? stageOf(net, routes, day) : NO_STAGE), [net, routes, day]);
  const draw = useMemo(() => buildScene(net, routes, day, stage, tone), [net, routes, day, stage, tone]);
  const picture = useMemo(() => draw(frame, live), [draw, frame, live]);

  const picks = picking !== null;
  // While choosing, the user moves the camera. After a cut, fly from there
  const [dragged, setDragged] = useState<Camera>();
  const left = useRef<Camera>(undefined);
  /** Someone is using the map, so do not turn it under their hand */
  const [busy, setBusy] = useState(false);
  const roaming = picks && size.width >= WIDE && room === 0 && frame.far === 0 && !busy && picking.name === null && (dragged?.zoom ?? 99) > LOW_ENOUGH;
  /** This computer cannot keep up, so the city has no lit windows and simpler trains */
  const [light, setLight] = useState(false);
  const speed = useRef({ last: 0, slow: 0 });
  // Turn with the slow clock, starting and stopping gently
  const orbit = useRef({ clock: 0, degrees: 0, pace: 0 });
  /** Minutes that have passed on the tracks in the opening view */
  const service = useRef(0);
  const passed = Math.max(0, frame.idle - orbit.current.clock);
  const pace = roaming ? Math.min(1, orbit.current.pace + passed / 2) : Math.max(0, orbit.current.pace - passed * 2);
  orbit.current = { clock: frame.idle, degrees: picks ? orbit.current.degrees + passed * pace * ORBIT : 0, pace };
  const shots = useMemo(() => {
    const all = [...net.stations.values()].map((p): [number, number, number] => [p.lon, p.lat, 0]);
    // The cutting page looks at the city centre. The southernmost stations are just below the screen, one drag away. Phones are too narrow, so they still show everything
    const middle = picks && size.width >= WIDE ? all.filter(([lng, lat]) => lng > WEST && lat > SOUTH) : all;
    const low = { pitch: LOW_PITCH, bearing: day.story.bearing };
    return ([0, 1] as const).map((open) => ({
      nation: fitCamera(PENINSULA_TIPS, NATION_LOOK, size, wideSafe(safe(size, open))),
      // It opens right above the city centre. The list needs every line in view
      city: picks && size.width >= WIDE && !open ? overKl(size) : fitCamera(middle, CITY_LOOK, size, middle === all ? wideSafe(safe(size, open)) : { ...safe(size, open), top: 96, bottom: 96 }),
      close: stage.points.length ? fitCamera(stage.points, low, size, safe(size, open)) : null,
    }));
  }, [net, day, stage, size, safe, picks]);
  const turned = (c: Camera): Camera => ({ ...c, bearing: c.bearing + orbit.current.degrees });
  const at = (which: "nation" | "city" | "close") => between(which === "city" && picks ? turned(shots[0]!.city) : (shots[0]![which] ?? shots[0]!.city), shots[1]![which] ?? shots[1]!.city, room);
  const city = at("city");
  const wide = { ...city, bearing: city.bearing + Math.min(frame.t, 15) * DRIFT };
  const close = at("close");
  const kl = between(at("nation"), picking ? city : (day.id === "X" && left.current) || wide, 1 - frame.far);
  const planned = picking ? kl : between(kl, { ...close, zoom: close.zoom - 0.9 * frame.reroute }, frame.fly);
  const camera = picking && dragged ? turned(dragged) : planned;
  const firstCamera = useRef(camera);
  const painted = useRef(tone);

  useEffect(() => {
    const map = new MapView({
      container: box.current!,
      style: basemap(painted.current),
      ...firstCamera.current,
      maxPitch: 75,
      interactive: false, // The timeline controls the camera
      attributionControl: false, // Sources are in the footer
      canvasContextAttributes: { antialias: true },
    });
    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    // deck.gl reads the height of the map from a place that newer versions of the map no longer have
    if (!("transform" in map)) Object.defineProperty(map, "transform", { value: { get height() { return map.getContainer().clientHeight; } } });
    const among = new MapboxOverlay({ interleaved: true, layers: [] });
    map.addControl(among);
    map.addControl(overlay);
    map.on("resize", () => {
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      setSize({ width, height });
    });
    // The recorder waits for the streets before taking a frame
    map.on("render", () => (map.getContainer().dataset.settled = String(map.areTilesLoaded())));
    setView({ map, overlay, among });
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

  useEffect(() => {
    if (!view) return;
    const { map } = view;
    const show = () => showSkyline(map, picks);
    if (map.getSource("busy")) return show();
    map.once("style.load", show);
    return () => {
      map.off("style.load", show);
    };
  }, [view, picks]);

  useEffect(() => {
    if (picks && !lights) void loadLights().then(setLights);
  }, [picks]);

  const handlers = useRef(picking);
  const segments = useMemo(() => (picks ? segmentsOf(net, routes) : []), [picks, net, routes]);
  useLayoutEffect(() => {
    handlers.current = picking;
    if (picking) left.current = camera;
  });
  useEffect(() => {
    if (!view || !picks) return;
    const { map } = view;
    const moves = [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.doubleClickZoom];
    for (const m of moves) m.enable();
    // Can zoom out to the whole peninsula, but not wander off to other countries
    map.setMinZoom(5.4);
    map.setMaxBounds([[93, -3], [111, 11]]);
    let rest: ReturnType<typeof setTimeout> | undefined;
    const touched = () => {
      setBusy(true);
      clearTimeout(rest);
      rest = setTimeout(() => setBusy(false), REST);
    };
    const follow = (e: { originalEvent?: unknown }) => {
      if (!e.originalEvent && !map.isZooming() && !map.isMoving()) return; // Ignore moves made by the program
      touched();
      orbit.current.pace = 0;
      const { lng, lat } = map.getCenter();
      setDragged({ center: [lng, lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() - orbit.current.degrees });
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
      touched();
      if (map.isMoving()) return;
      const track = trackAt(e.point);
      cursor.cursor = track ? "pointer" : "grab";
      handlers.current?.onPoint(track);
    };
    const click = (e: { point: { x: number; y: number } }) => {
      const track = trackAt(e.point);
      if (track) handlers.current?.onPick(track);
    };
    const leave = () => handlers.current?.onPoint(null); // The mouse went to the panel, so the map stops pointing
    map.on("mousemove", point);
    map.on("mouseout", leave);
    map.on("click", click);
    for (const start of ["mousedown", "touchstart", "wheel"] as const) map.on(start, touched);
    return () => {
      for (const m of moves) m.disable();
      map.off("move", follow);
      map.off("mousemove", point);
      map.off("mouseout", leave);
      map.off("click", click);
      for (const start of ["mousedown", "touchstart", "wheel"] as const) map.off(start, touched);
      clearTimeout(rest);
      setBusy(false);
      map.setMaxBounds(null);
      cursor.cursor = "";
      setDragged(undefined);
    };
  }, [view, picks, segments]);

  useLayoutEffect(() => {
    if (!view) return;
    if (!(picking && dragged) || orbit.current.pace > 0) view.map.jumpTo(camera);
    view.overlay.setProps({ layers: picture.layers });
    view.among.setProps({ layers: picture.among(service.current, camera, lights, light) });
    if (light || orbit.current.pace < 1) return void (speed.current = { last: 0, slow: 0 });
    const now = performance.now();
    const { last, slow } = speed.current;
    const took = last ? now - last : 0;
    // Longer than a second means the tab was in the background
    speed.current = { last: now, slow: took > 1000 ? 0 : Math.max(0, slow + (took > TOO_SLOW ? 1 : -1)) };
    if (speed.current.slow > 12) {
      view.map.setPixelRatio(1);
      setLight(true);
    }
  });

  service.current += (passed / MINUTES_PER_SECOND / 60) * timesReal(camera.zoom);

  const screen = viewportOf(camera, size);
  /** During the flight the labels of columns and break would pile up, so show them on arrival */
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
  // Big numbers must stay on screen
  const half = (size.width < 700 ? 84 : 112 * small) + 6;
  const farRight = size.width - (safe(size, settled).right - safe(size, 0).right) - half;
  for (const p of live.peak.pillars) {
    if (!p.turnback) continue;
    const x = spot.get(p.gate)!.x + (nudge.get(p.gate) ?? 0);
    if (frame.fly === 1) nudge.set(p.gate, (nudge.get(p.gate) ?? 0) + Math.max(half, Math.min(farRight, x)) - x);
  }
  const put = (key: string) => ({ transform: `translate(${spot.get(key)!.x + (nudge.get(key) ?? 0)}px, ${spot.get(key)!.top}px)` });
  const sides = smallNames(live.peak.pillars, spot, small);

  // Place line names once, from where the camera stops, so they do not jump around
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
    // Also avoid the label of the break
    const label = picture.anchors.find((a) => a.key === "break");
    if (label) {
      const [x, y] = flat.project(label.at) as [number, number];
      busy.push([x - 130, y, x + 130, y + 115 * small]);
    }
    // Keep names off the affected line too
    for (const { path } of [...routes.values()].filter((l) => day.lines.includes(l.line))) {
      for (let m = 0; m < path.length; m += 150) {
        const [x, y] = flat.project(path.at(m)) as [number, number];
        busy.push([x - 4, y - 4, x + 4, y + 4]);
      }
    }
    const around = safe(size, settled);
    // Columns grow and their labels ride on top, so keep the whole column clear
    const columns = live.peak.pillars.flatMap((p) => {
      const [x, y, metres] = stage.tops.get(p.gate)!;
      const [at, top] = flat.project([x, y, metres]) as [number, number];
      const [foot, base] = flat.project([x, y, 0]) as [number, number];
      const half = p.turnback ? 112 * small : 24 + widthOf(p.name);
      const column = [Math.min(at, foot) - half, top - (p.turnback ? 145 * small : 40), Math.max(at, foot) + half, base + 12];
      return p.turnback ? [column, [foot - 130, base, foot + 130, base + 40]] : [column];
    });
    busy.push(...columns);
    // The cutting page also shows two hub names. Line names avoid them
    if (picking) {
      for (const [key, left, right, top, bottom] of [["city", 4, 100, -4, 28], ["trx", 4, 56, -4, 28]] as const) {
        const at = picture.anchors.find((a) => a.key === key)?.at;
        if (at) busy.push([middleOf(at) + left, flat.project([...at])[1]! + top, middleOf(at) + right, flat.project([...at])[1]! + bottom]);
      }
    }
    const corners = TOWERS.map((at) => flat.project([...at]) as [number, number]);
    const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
    const towers = picking ? [Math.min(...xs), Math.min(...ys) - 40, Math.max(...xs), Math.max(...ys)] : null;
    const others = [...routes.values()].filter((l) => !day.lines.includes(l.line));
    const names = lineNames(others, look, size, around, busy, middle, towers);
    // Lines outside this view get their name where the whole network would show it, for people who move the map there
    if (picking) names.push(...lineNames(others.filter((l) => !names.some((n) => n.line === l.line)), shots[1]!.city, size, around, [], middle));
    // Where the base map must leave out place names. When the user moves the map the screen positions change, so then only avoid line names.
    const keep = names.map((n) => [...n.box]);
    if (stage.tops.size) {
      keep.push([0, 0, size.width, 64], [0, size.height - around.bottom * 0.75, size.width - around.right + 60, size.height]);
      if (label) keep.push([middleOf(label.at) - 150 * small, flat.project(label.at)[1]! - 12, middleOf(label.at) + 150 * small, flat.project(label.at)[1]! + 90]);
      keep.push(...columns);
    }
    return { names, keep };
    // The break never moves within a day, so no need to redo this every frame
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
    // Station names never change within a day, so changing numbers does not redo this
  }, [view, keep, tracks]);
  /** Push the label of the break below any small column standing right behind it */
  const under = spot.get("break");
  const drop = under ? Math.max(0, ...live.peak.pillars.filter((p) => !p.turnback && Math.abs(spot.get(p.gate)!.foot - under.x) < 150 * small).map((p) => spot.get(p.gate)!.base + 24 - (under.top + 30))) : 0;
  /** Whether this spot touches the big number of a turn-back station */
  const onLabel = (left: number, right: number, top: number, bottom: number) =>
    live.peak.pillars.some((p) => {
      const to = spot.get(p.gate)!;
      const x = to.x + (nudge.get(p.gate) ?? 0);
      return p.turnback && left < x + 100 * small && right > x - 100 * small && top < to.top - 24 && bottom > to.top - 125 * small;
    });
  /** Whether it touches a column */
  const onPillar = (left: number, right: number, y: number) => live.peak.pillars.some((p) => {
    const to = spot.get(p.gate)!;
    return left < to.x + 24 && right > to.x - 24 && y > to.top - 10 && y < to.base + 10;
  });
  /** Names already on screen: left, right, top. The two hubs come first */
  const shownNames = ([["city", 100], ["trx", 56]] as const).map(([key, wide]) => [spot.get(key)!.x, spot.get(key)!.x + wide, spot.get(key)!.top - 4]);
  const middleX = spot.get("break")?.x ?? size.width / 2;

  return (
    <div className="scene">
      <div ref={box} className="map" />
      {picking && <div className="vignette" style={{ opacity: 1 - frame.far }} />}
      <div className="haze" style={{ opacity: picking ? 0.7 * (1 - frame.far) : frame.fly }} />
      {names.map(({ line, name, color, at, box }) => {
        const [x, y] = screen.project(at) as [number, number];
        // While the city turns, names come close to each other. The later one steps back
        const [left, top, right] = [x + 2, y - 36, x + 2 + box[2]! - box[0]!];
        const free = !shownNames.some((o) => left < o[1]! && o[0]! < right && Math.abs(top - o[2]!) < 32) && left > 0 && right < size.width && top > 70 && y < size.height - 150;
        if (free) shownNames.push([left, right, top]);
        return (
          <div key={line} className="anchor line" aria-hidden={picking && !free ? true : undefined} style={{ transform: `translate(${x}px, ${y}px)`, opacity: picking ? (free ? 1 - frame.far : 0) : frame.fly ** 4 * (1 - 0.6 * frame.reroute) }}>
            <p className="line-name"><i style={{ background: `rgb(${lit(color, tone).join()})` }} />{name}</p>
          </div>
        );
      })}
      {!day.mainStop.has("KJ15") && (
        <div className="anchor" style={{ ...put("city"), opacity: frame.fly > 0.6 || spot.get("city")!.x > size.width - safe(size, settled).right + 40 || spot.get("city")!.top < 80 || frame.far > 0.02 || nearLabel(spot.get("city")!, live.peak.pillars, spot, small) || onPillar(spot.get("city")!.x, spot.get("city")!.x + 100, spot.get("city")!.top + 12) ? 0 : 1 }}>
          <p className="city-label">KL Sentral</p>
        </div>
      )}
      {picking && (
        <div className="anchor" style={{ ...put("trx"), opacity: frame.far > 0.02 || !roomBeside(spot.get("city")!, spot.get("trx")!) ? 0 : 1 }}>
          <p className="city-label">TRX</p>
        </div>
      )}
      {spot.has("break") && <BreakLabel day={day} live={live} frame={frame} landed={landed} style={{ transform: `translate(${spot.get("break")!.x}px, ${spot.get("break")!.top + drop}px)` }} />}
      {picking?.name && spot.has("preview") && (
        <div className="anchor" style={{ ...put("preview"), opacity: frame.far > 0.02 ? 0 : 1 }}>
          <p className={roomBeside(spot.get("city")!, spot.get("preview")!) ? "pointed" : "pointed lower"}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="2.8" /><circle cx="6" cy="18" r="2.8" /><path d="M8.3 7.7 20 18M8.3 16.3 20 6" /></svg>
            <span className="do">{touch ? "Tap" : "Click"} to cut · </span><span className="which">{picking.name}</span>
          </p>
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

/** Whether the labels of two places overlap: the second must be outside the first one's label */
const roomBeside = (first: { x: number; top: number }, second: { x: number; top: number }): boolean =>
  second.x > first.x + 104 || second.x < first.x - 180 || Math.abs(second.top - first.top) > 60;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Whether it touches the big number on top of a column */
function nearLabel({ x, top }: { x: number; top: number }, pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number }>, scale: number): boolean {
  return pillars.some((p) => {
    const at = spot.get(p.gate)!;
    return p.turnback && x + 110 > at.x - 115 * scale && x < at.x + 115 * scale && top + 26 > at.top - 140 * scale && top < at.top + 10;
  });
}

/** When two turn-back stations are too close, push their big numbers apart */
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
  // Keep them off other columns too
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

/** Where a station name goes: how far from the top of the column, and which way it is aligned */
interface NameSpot {
  dx: number;
  dy: number;
  align: "center" | "left" | "right";
}

/** Width of a station name on screen. Same font as .pillar-name in style.css. */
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

/** Names of the small stations in between: try above the column, then beside it (from the top down), one row higher, then below its foot. Hidden only if every spot touches another label or column. */
function smallNames(pillars: readonly Pillar[], spot: ReadonlyMap<string, { x: number; top: number; base: number; foot: number }>, scale: number): Map<string, NameSpot> {
  const mid = spot.get("break");
  const taken: (Box & { of?: string })[] = mid ? [{ left: mid.x - 135 * scale, right: mid.x + 135 * scale, top: mid.top + 24, bottom: mid.top + 110 * scale }] : [];
  for (const p of pillars) {
    const { x, top, base, foot } = spot.get(p.gate)!;
    // Columns near the edge look tilted, so reserve them piece by piece
    for (let i = 0; i < 8; i++) {
      const [a, b] = [i / 8, (i + 1) / 8].map((f) => x + (foot - x) * f) as [number, number];
      const up = base - top;
      taken.push({ left: Math.min(a, b) - 19 * scale, right: Math.max(a, b) + 19 * scale, top: top - 4 + (up * i) / 8, bottom: top + (up * (i + 1)) / 8, of: p.gate });
    }
    // TURNBACK sits on the outer side of the foot
    if (p.turnback) taken.push(foot < (mid?.x ?? 0) ? { left: foot - 130, right: foot, top: base + 4, bottom: base + 38 } : { left: foot, right: foot + 130, top: base + 4, bottom: base + 38 });
    // Only a small column's own name may go right above it, or stations get mixed up
    if (!p.turnback) taken.push({ left: x - 16 * scale, right: x + 16 * scale, top: top - 34, bottom: top, of: p.gate });
    if (p.turnback) taken.push({ left: x - 105 * scale, right: x + 105 * scale, top: top - 140 * scale, bottom: top });
  }
  const out = new Map<string, NameSpot>();
  for (const p of pillars.filter((q) => !q.turnback).sort((a, b) => b.people - a.people)) {
    const { x, top, base, foot } = spot.get(p.gate)!;
    const wide = widthOf(p.name);
    const beside = 21;
    const line = 14; // Same height as .pillar-name in style.css
    const over = (up: number): NameSpot => ({ dx: 0, dy: -up - line, align: "center" });
    // On phones a name beside a column would look like it belongs to the next one, so only above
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

function BreakLabel({ day: { id, shuttle, story }, live: { status, trainEveryMin, plan }, frame, landed, style }: Pick<Props, "day" | "live" | "frame"> & { landed: number; style: { transform: string } }) {
  /** Nobody announced a shuttle train for your own cut, so say that it is assumed */
  const train = `${id === "X" ? "Assumed shuttle" : "Shuttle"} train every ${trainEveryMin} min`;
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
    more = shuttle?.crosses && trainEveryMin !== null ? `${train}${busesOut(plan, frame.busMinute) > 0 ? ", plus buses" : ""}` : "Buses only";
  } else if (shuttle && trainEveryMin !== null && frame.trains > 0) {
    more = shuttle.crosses ? train : "No shuttle train reaches here";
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
  // Small stations in between show only their name. The numbers are in the panel's table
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
