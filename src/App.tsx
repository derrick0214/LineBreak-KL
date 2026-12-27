import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readBundled } from "./data/bundled";
import { type BaseData, loadBase } from "./data/load";
import type { IncidentId } from "./engine/scenarios";
import { parseRoutes, type Route } from "./scene/geometry";
import { PEOPLE_PER_DOT_ABOVE } from "./scene/city";
import { PEOPLE_PER_DOT } from "./scene/pillars";
import { Scene } from "./scene/Scene";
import { type Day, type Dispatch, loadDay, loadSandbox, type Peak, type Sandbox, type Settings } from "./story/incident";
import { type Status, statusAt } from "./story/notices";
import { isSandboxSlug, PICKING, sectionFromSlug } from "./story/sandbox";
import { STORIES } from "./story/stories";
import type { TalkDays } from "./story/talk";
import { busesOut, clamp01, clockText, durationOf, ease, type Frame, frameAt, openingOf, playFrom, stepAt, wholeWaiting } from "./story/timeline";
import { About } from "./ui/About";
import { Figures } from "./ui/Figures";
import { canDraw, Flat, FlatStory } from "./ui/Flat";
import { NoticeBoard } from "./ui/NoticeBoard";
import { Panel } from "./ui/Panel";
import { Demo } from "./ui/Demo";
import { NoticeReader } from "./ui/Reader";
import { PastDays } from "./ui/PastDays";
import { Rescue } from "./ui/Rescue";
import { segmentName, SegmentPicker } from "./ui/SegmentPicker";
import { Talk } from "./ui/Talk";
import { pickSafe, replaySafe } from "./ui/safe";
import { type Theme, ThemeButton, useTheme } from "./ui/Theme";
import { Timeline } from "./ui/Timeline";
import { ARRIVE_MS, DIVE_MS, useDive, useGlide, useIdle } from "./ui/useMotion";
import { usePlayer } from "./ui/usePlayer";
import { buses, people, percent, sentence, shortClause, touch } from "./ui/words";

const IDS = Object.keys(STORIES) as IncidentId[];

interface Loaded {
  base: BaseData;
  routes: Map<string, Route>;
  day: Day;
  /** Only when cutting your own segment */
  sandbox: Sandbox | null;
  /** Only for the 90-second story */
  talk: TalkDays | null;
}

/** The old 90-second story. No button leads to it, only the URL #talk */
const TALK_SLUG = "talk";

/** The URL can name a date or a segment and opens it directly, for example #2026-12-08 or #pick/KJ14-KJ15. With nothing there it opens the page for cutting your own. */
const slugFromUrl = (): string => window.location.hash.slice(1);

/** The four real disruptions are kept once loaded. Your own cuts are recalculated each time, which is fast */
function makeLoader() {
  const common = (async () => {
    const [base, routes] = await Promise.all([loadBase(readBundled), readBundled("lines.geojson").then(parseRoutes)]);
    // Place names on the map use the same font, so have it ready first
    await document.fonts.load('500 12px "IBM Plex Sans Variable"').catch(() => []);
    return { base, routes };
  })();
  const days = new Map<IncidentId, Promise<Day>>();
  let sandbox: Promise<Sandbox> | undefined;
  return async (slug: string): Promise<Loaded> => {
    const { base, routes } = await common;
    const known = IDS.find((i) => STORIES[i].slug === slug);
    if (isSandboxSlug(slug) || (!known && slug !== TALK_SLUG)) {
      sandbox ??= loadSandbox(base, readBundled, new Map([...routes].map(([line, r]) => [line, r.name])));
      const box = await sandbox;
      const section = sectionFromSlug(base.net, slug);
      return { base, routes, talk: null, sandbox: box, day: section ? await box.cut(section) : box.whole };
    }
    const dayOf = (id: IncidentId) => {
      let day = days.get(id);
      if (!day) days.set(id, (day = loadDay(base, readBundled, id)));
      return day;
    };
    if (slug === TALK_SLUG) {
      const [A, B] = await Promise.all([dayOf("A"), dayOf("B")]);
      return { base, routes, sandbox: null, day: A, talk: { A, B } };
    }
    return { base, routes, talk: null, sandbox: null, day: await dayOf(known!) };
  };
}

export function App() {
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState(false);
  const theme = useTheme();
  /** Without 3D graphics: the recorded story and tables instead of the map */
  const [flat, setFlat] = useState(() => !canDraw());
  const [load] = useState(makeLoader);
  const latest = useRef("");
  /** The flight in from the whole peninsula happens only once */
  const [arrived, setArrived] = useState(false);
  const onArrive = useCallback(() => setArrived(true), []);

  const open = useCallback(
    (slug: string) => {
      latest.current = slug;
      load(slug).then(
        (loaded) => {
          if (latest.current === slug) setData(loaded); // After two quick clicks, show only the last one
        },
        (e: unknown) => {
          console.error(e); // Details for developers
          setError(true);
        },
      );
    },
    [load],
  );
  useEffect(() => {
    open(slugFromUrl());
    const onHash = () => open(slugFromUrl()); // The browser's back button
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [open]);

  if (error) return <p className="failed">The data did not load. Please reload the page.</p>;
  if (!data) return null;
  const go = (slug: string) => void (window.location.hash = slug);
  // If drawing fails, never leave a black screen. Opening another page tries again
  return (
    <Rescue page={data.talk ? TALK_SLUG : data.day.key} onBack={() => go(PICKING.slug)} onNoGraphics={() => setFlat(true)}>
      {data.talk && flat ? (
        <FlatStory onLeave={() => go(PICKING.slug)} />
      ) : data.talk ? (
        <Talk net={data.base.net} routes={data.routes} days={data.talk} theme={theme} onLeave={() => go(PICKING.slug)} />
      ) : (
        <Replay {...data} flat={flat} theme={theme} onOpen={go} landed={arrived} onArrive={onArrive} />
      )}
    </Rescue>
  );
}

/** On narrow screens the panel would cover the map, so start with it closed */
const roomForPanel = () => window.innerWidth >= 900;

interface ReplayProps extends Loaded {
  theme: Theme;
  flat: boolean;
  onOpen: (slug: string) => void;
  /** Whether this visit has already flown into KL */
  landed: boolean;
  onArrive: () => void;
}

function Replay({ base: { net }, routes, day, sandbox, theme, flat, onOpen, landed, onArrive }: ReplayProps) {
  // If the user asked for less motion, do not dive and do not keep things moving while paused
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const picking = day.closed.size === 0;
  const lastStart = day.chapters.at(-1)!.start;
  const duration = durationOf(day.chapters);
  /** The moment with the most people */
  const peakAt = openingOf(day.chapters);
  const opening = picking ? 0 : still ? peakAt : playFrom(day.chapters);
  const player = usePlayer(duration, opening, still);
  const { t, playing, play, pause, seek } = player;
  const [ready, setReady] = useState(flat);
  /** The first time, fly in from the whole peninsula. After that, dive from KL only */
  const arrived = still || landed || flat;
  const dive = ease(useDive(day.key, ready, still || (picking && arrived), arrived ? DIVE_MS : ARRIVE_MS));
  useEffect(() => {
    if (dive === 1) onArrive();
  }, [dive, onArrive]);
  const [demo, setDemo] = useState(false);
  const idle = useIdle(ready && !playing && !still && !demo);

  const [changed, setChanged] = useState<Readonly<Record<string, Settings>>>({});
  const settings = changed[day.key] ?? day.defaults;
  const [open, setOpen] = useState(roomForPanel);
  /** The cutting page shows the map first. The list opens on request */
  const [list, setList] = useState(flat && roomForPanel);
  /** Phones only: the description of the cutting page waits behind an arrow, so the map gets the screen */
  const [folded, setFolded] = useState(true);
  const moment = useMemo(() => frameAt(t, day.chapters, day.notices, settings.durationMin), [t, day, settings.durationMin]);
  const frame = useMemo(() => ({ ...moment, idle, fly: Math.min(moment.fly, dive), far: arrived ? moment.far : Math.max(moment.far, 1 - dive) }), [moment, idle, dive, arrived]);
  const { noticeMinute } = frame;
  const status = useMemo(() => (noticeMinute === null ? null : statusAt(day.notices, noticeMinute)), [day, noticeMinute]);
  const peak = useMemo(() => day.peak(settings), [day, settings]);
  const dispatch = useMemo(() => day.dispatch(settings), [day, settings]);
  /** The segment chosen in the list */
  const [preview, setPreview] = useState<string | null>(null);
  /** The form of a notice is open */
  const [reading, setReading] = useState(false);
  /** The segment under the mouse: lights up on the map only and leaves the list alone, or it would change on the way to the button */
  const [hover, setHover] = useState<string | null>(null);
  const pointed = picking ? (hover ?? preview) : null;
  const { busCycleMin, trainEveryMin } = settings;
  const live = useMemo(
    () => ({ peak, plan: dispatch.plan, busCycleMin, trainEveryMin, status, preview: pointed }),
    [peak, dispatch, busCycleMin, trainEveryMin, status, pointed],
  );

  const onReady = useCallback(() => setReady(true), []);
  // A date or your own cut starts playing by itself. Without motion it opens at the peak and stays there
  useLayoutEffect(() => {
    pause();
    seek(opening);
    if (ready && !picking && !still) play();
  }, [day.key, ready]);

  const dispatching = frame.kind === "dispatch";
  const own = sandbox !== null && !picking; // For your own cut the panel stays open, so you see at once how many buses are needed
  /** The dispatch panel is there from the chapter where people are let off */
  const panelFrom = day.chapters.find((c) => c.kind === "setdown" || c.kind === "dispatch")?.start ?? 0;
  const showPanel = open && !picking && (own || t >= panelFrom);
  const showBoard = open && status !== null;
  const showPicker = list && picking;
  const anyPanel = showPanel || showBoard || showPicker;
  // How far the map makes room while the panel is open
  const room = !anyPanel ? 0 : own || status || picking || day.notices.length > 0 ? 1 : clamp01(t - panelFrom);
  const toList = useGlide(showPicker ? 1 : 0, still);
  const openSection = (a: string, b: string) => onOpen(`${PICKING.slug}/${a}-${b}`);
  const cut = (track: string) => {
    setPreview(null); // coming back later, nothing is pointed at
    setHover(null);
    openSection(...net.tracks.get(track)!);
  };
  const pickerFor = (track: string | null, section: { name: string; track: string } | null = null) =>
    sandbox && <SegmentPicker key={day.key} done={own} section={section} net={net} routes={routes} warnings={sandbox.warnings} track={track} onPreview={setPreview} onCut={cut} />;
  const toBuses = () => {
    if (!roomForPanel()) setOpen(false); // On phones the panel would cover the map
    seek(still ? lastStart + 6 : lastStart); // For people who want no motion, stop at a moment when buses are running
    if (!still) play();
  };
  const change = (next: Settings) => {
    setChanged((all) => ({ ...all, [day.key]: next }));
    const owned = (s: Settings) => s.buses.reduce((n, b) => n + b.count, 0);
    if (owned(next) === 0 || owned(next) === owned(settings) || !roomForPanel()) return;
    // Changing the number of buses shows them leaving at once, unless they are already on the road
    if (dispatching && busesOut(dispatch.plan, frame.busMinute) > 0) return;
    if (day.dispatch(next).plan.steps.some((s) => [...s.buses.values()].some((n) => n > 0))) toBuses();
    else if (!dispatching) seek(lastStart + 4); // If none are needed, the caption says why
  };
  const openPanel = () => {
    if (picking) return setList(true);
    setOpen(true);
    if (status || sandbox || t >= panelFrom) return;
    pause(); // opened to read the numbers, so hold still at the peak
    seek(peakAt);
  };

  return (
    <main data-ready={ready || undefined} data-arrived={arrived || undefined} className={[anyPanel && "with-panel", picking && "picking", picking && !flat && folded && "folded", flat && "is-flat"].filter(Boolean).join(" ") || undefined}>
      {flat ? <Flat stations={peak.pillars} plan={dispatch.plan} minute={dispatching ? frame.busMinute : null} /> : <Scene
        net={net}
        routes={routes}
        day={day}
        live={live}
        frame={frame}
        tone={theme.tone}
        safe={picking ? pickSafe : replaySafe}
        room={picking ? toList : room}
        picking={picking ? { name: pointed && segmentName(net, pointed), onPoint: setHover, onPick: cut } : null}
        onReady={onReady}
      />}
      <nav className="days" aria-label="Choose a disruption">
        <span className="brand">LineBreak KL</span>
        <button type="button" aria-current={sandbox ? "true" : undefined} onClick={() => onOpen(PICKING.slug)}>{PICKING.date}</button>
        <PastDays stories={IDS.map((id) => STORIES[id])} current={sandbox ? null : day.story.slug} onOpen={onOpen} />
        <button type="button" className="to-demo" onClick={() => { pause(); setDemo(true); }}>
          <svg viewBox="0 0 11 12" aria-hidden="true"><path d="M0 0l11 6-11 6z" /></svg>Watch demo
        </button>
        <span className="simulated">Simulation<span className="more">, not live</span></span>
        <ThemeButton {...theme} />
      </nav>
      <div className="words">
        <Caption flat={flat} frame={frame} day={day} peak={peak} dispatch={dispatch} settings={settings} status={status} panel={showPanel} unfold={picking && !flat ? { open: !folded, onPress: () => setFolded(!folded) } : null} />
        {!picking && <Timeline player={player} chapters={day.chapters} index={frame.index} />}
        <div className="foot">
          {flat ? <span /> : <Legend day={day} frame={frame} />}
          <About key={day.key} day={day} settings={settings} />
        </div>
        <p className="credit">Student project, not affiliated with Rapid KL. <span className="rest">Map </span>© OpenStreetMap<span className="rest">, OpenFreeMap. Building heights: Google Open Buildings. Data: data.gov.my</span></p>
      </div>
      {showPanel && (
        <Panel
          day={day}
          stations={peak.pillars}
          settings={settings}
          dispatch={dispatch}
          minute={dispatching ? frame.busMinute : null}
          onBuses={toBuses}
          onChange={change}
          onClose={() => setOpen(false)}
        >
          {own && (day.closed.size === 1 ? pickerFor([...day.closed][0]!) : pickerFor(null, { name: day.story.section!, track: [...day.closed][0]! }))}
        </Panel>
      )}
      {showPicker && (
        <aside className="panel" aria-label="Choose a track">
          <div className="answer">
            <h2>Which segment to cut?</h2>
            <button type="button" className="close" onClick={() => setList(false)}>Close</button>
            <p>{flat ? "Choose a line and a segment." : `${touch ? "Tap" : "Click"} a track on the map, or choose one here.`}</p>
          </div>
          {/* While a notice is being checked, only its own section can be cut */}
          {!reading && pickerFor(preview)}
          <NoticeReader onOpen={setReading} onConfirm={(section) => openSection(...section)} />
        </aside>
      )}
      {showBoard && <NoticeBoard status={status} sources={day.sources} onClose={() => setOpen(false)} />}
      {demo && <Demo onClose={() => setDemo(false)} />}
      {!anyPanel && (
        <button type="button" className="open-panel" onClick={openPanel}>{picking && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14" /></svg>}{status ? "View notices" : picking ? "Choose from a list" : "Dispatch panel"}</button>
      )}
    </main>
  );
}

interface CaptionProps {
  flat: boolean;
  frame: Frame;
  day: Day;
  peak: Peak;
  dispatch: Dispatch;
  settings: Settings;
  status: Status | null;
  /** The panel is open and already shows the warnings */
  panel: boolean;
  /** The arrow that shows the description on phones, null where there is none */
  unfold: { open: boolean; onPress: () => void } | null;
}

function Caption(props: CaptionProps) {
  const [title, first, second] = captionOf(props);
  return (
    <header>
      <h1>{title}</h1>
      {props.unfold && (
        <button type="button" className="unfold" aria-label="Description" aria-expanded={props.unfold.open} onClick={props.unfold.onPress}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>
        </button>
      )}
      <p>{first}{second && <> <br />{second}</>}</p>
      {props.day.id === "X" && !props.panel && props.day.story.warnings.map((w) => <p key={w} className="data-warning">{w}</p>)}
    </header>
  );
}

const Clock = ({ minute }: { minute: number }) => <time><Figures>{clockText(minute)}</Figures></time>;

function captionOf({ flat, frame, day, peak, dispatch: { plan }, settings, status }: CaptionProps): [ReactNode, ReactNode, ReactNode?] {
  const { story } = day;
  const sandbox = day.id === "X";
  switch (frame.kind) {
    case "usual": {
      if (sandbox && flat) return [story.usual.title, "Choose a segment from the list to see who needs a shuttle, who can switch lines, and how many buses it takes."];
      if (sandbox) return [story.usual.title, `${touch ? "Tap" : "Click"} a track to see who needs a shuttle, who can switch lines, and how many buses it takes.`, `Drag to move the map, ${touch ? "pinch" : "scroll"} to zoom.`];
      const aboard = Math.round([...day.usual.values()].reduce((a, b) => a + b, 0) / 1000) * 1000;
      return [story.usual.title, `${story.usual.when}, about ${people(aboard)} people are on trains.`];
    }
    case "break":
      return [story.broken.title, ...story.broken.lines];
    case "notices":
      return noticeCaption(status!, story.broken.title);
    case "setdown": {
      const turnbacks = peak.pillars.filter((p) => p.turnback).length;
      const total = peak.pillars.reduce((n, p) => n + Math.round(p.people), 0); // Adds up to the numbers on the columns
      return [
        <><Clock minute={story.startMin + Math.max(0, frame.minute)} />, whole trains emptied</>,
        `${sandbox ? `${story.broken.title}. ` : ""}Trains turn back at each end of the break, and everyone has to get off.`,
        turnbacks === peak.pillars.length
          ? `${people(sandbox ? total : Math.round(total / 100) * 100)} people need to cross this hour. ${settings.trainEveryMin === null ? "There is no shuttle train." : sandbox ? `This assumes a shuttle train every ${settings.trainEveryMin} min that holds ${settings.trainCapacity}.` : `One shuttle train holds ${settings.trainCapacity}.`}`
          : `These ${["zero", "one", "two", "three", "four"][turnbacks]} stations are ${percent(day.entryShare)} of entries, but ${percent(peak.demandShare)} of the people who need a shuttle.`,
      ];
    }
    case "reroute":
      if (!day.change) {
        const perHour = day.totals.reroute * day.hourShare[Math.floor(story.startMin / 60)]!;
        return [
          day.totals.bridge > 0 ? "Some people can switch lines" : "Everyone can switch lines",
          `Blue is people taking another line: ${people(perHour)} this hour, each adding 15 minutes at most.`,
          day.totals.bridge > 0 ? undefined : "So this cut needs no buses.",
        ];
      }
      return [
        "Who can switch lines, and who cannot",
        `Blue is people taking another line. That day, trips with another route fell ${percent(-day.change.reroute)}. Trips with none fell ${percent(-day.change.bridge)}.`,
        story.warnings[0],
      ];
    case "dispatch": {
      const now = settings.buses[0]!.count;
      const later = settings.buses.slice(1).reduce((n, b) => n + b.count, 0);
      const none = now + later === 0;
      const waiting = [...wholeWaiting(plan, frame.busMinute).values()].reduce((a, b) => a + b, 0);
      const before = plan.steps.some((x) => x.at < frame.busMinute && [...x.backlog.values()].some((n) => n >= 0.5));
      const short = shortClause(plan, day.trusted, none);
      const sent = `${buses(now)} ${now === 1 ? "goes" : "go"} out`;
      const times = [...new Set(settings.buses.slice(1).filter((b) => b.count > 0).map((b) => b.arrivesAt))].sort((a, b) => a - b);
      const plans = now > 0
        ? `${story.ifSent.replace("{buses}", sent)}${later > 0 ? ` and ${later} more follow` : ""}`
        : `${story.ifSent.split("{buses}")[0]}${buses(later)} ${later === 1 ? "arrives" : "arrive"} ${times.length > 1 ? "from" : "at"} ${clockText(story.startMin + (times[0] ?? 0))}`;
      return [
        <>{waiting > 0 ? <><Figures>{people(waiting)}</Figures> people waiting</> : before ? "Nobody left waiting" : "Nobody waiting"} at <Clock minute={story.startMin + frame.busMinute} /></>,
        none
          ? `${day.knownBuses === null && !sandbox ? "The notices do not say how many buses ran, so this starts from none" : "This assumes no buses"}. ${sentence(short)}.`
          : day.trusted && plan.busesNeeded.max === 0
          ? `${buses(now + later)} on hand, but none are needed.`
          : `${plans}, ${short}.`,
        busesOut(plan, frame.busMinute) === 0 && !none
          ? `No buses are on the road right now. ${settings.buses.every((b) => b.arrivesAt > stepAt(plan, frame.busMinute).at || b.count === 0) ? "They have not arrived yet" : day.shuttle?.crosses && settings.trainEveryMin !== null ? "The shuttle train can carry everyone" : "Nobody needs one"}.`
          : day.shuttle?.crosses && settings.trainEveryMin !== null
          ? sandbox
            ? `This assumes a shuttle train every ${settings.trainEveryMin} min that also carries people across. It can be turned off.`
            : `Trains turn back at each end and empty out. A shuttle train every ${settings.trainEveryMin} min is also carrying people across.`
          : "Trains turn back at each end and empty out. Only buses can take people across.",
      ];
    }
  }
}

function noticeCaption({ mode, shown, claims }: Status, before: string): [ReactNode, ReactNode, ReactNode?] {
  const latest = shown.at(-1);
  if (!latest) return [before, "Official notices came one after another, and the story kept changing."];
  const time = <Clock minute={latest.minute} />;
  if (claims) {
    return [<>{time}, official accounts disagree</>, `The ${clockText(claims[0].minute)} statement says service is restored. The ${clockText(claims[1].minute)} notice says trains still turn back.`, "We do not know which is right, so both stay up."];
  }
  const heading = { none: "", slow: "trains slowed", split: "trains turn back at both ends", conflict: "", restored: "service restored" }[mode];
  return [<>{time}, {heading}</>, `${latest.what}.`, latest.note && `${latest.note}.`];
}

/** Same colours as the map: red is the break, orange is people waiting, blue is people switching lines, green is buses */
function Legend({ day, frame: { kind } }: { day: Day; frame: Frame }) {
  const after = kind !== "usual" && kind !== "notices";
  return (
    <ul className="legend">
      <li><i className="dot riding" />1 dot = {day.service ? PEOPLE_PER_DOT_ABOVE : PEOPLE_PER_DOT} people</li>
      {after && kind !== "break" && <li><i className="bar waiting" />Still waiting</li>}
      {after && kind !== "break" && kind !== "dispatch" && day.shuttle?.crosses && <li><i className="bar carried" />Carried by shuttle train</li>}
      {after && day.totals.reroute > 0 && <li><i className="dot rerouted" />Switching lines</li>}
      {kind === "dispatch" && <li><svg className="bus-icon" viewBox="0 0 22 12" aria-hidden="true"><path d="M1 2.2Q1 1 2.2 1h16.2q1.3 0 1.7 1.3l.9 3.2V9.5H1z" /><path className="hole" d="M3 3h3.4v2.8H3zm4.6 0H11v2.8H7.6zm4.6 0h3.4v2.8h-3.4zm4.6 0h1.7l.9 2.8h-2.6z" /><circle cx="5.5" cy="9.7" r="1.8" /><circle cx="16.5" cy="9.7" r="1.8" /></svg>Bus, faded when empty</li>}
      {day.missingLines.includes("SA") && <li className="missing">Grey line: Shah Alam, no data that day</li>}
    </ul>
  );
}
