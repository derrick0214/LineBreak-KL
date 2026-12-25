import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readBundled } from "./data/bundled";
import { type BaseData, loadBase } from "./data/load";
import type { IncidentId } from "./engine/scenarios";
import { parseRoutes, type Route } from "./scene/geometry";
import { PEOPLE_PER_DOT } from "./scene/pillars";
import { Scene } from "./scene/Scene";
import { type Day, type Dispatch, loadDay, loadSandbox, type Peak, type Sandbox, type Settings } from "./story/incident";
import { inEnglish } from "./story/english";
import { type Status, statusAt } from "./story/notices";
import { isSandboxSlug, PICKING, sectionFromSlug } from "./story/sandbox";
import { STORIES } from "./story/stories";
import type { TalkDays } from "./story/talk";
import { busesOut, clamp01, clockText, durationOf, ease, type Frame, frameAt, openingOf, stepAt, wholeWaiting } from "./story/timeline";
import { About } from "./ui/About";
import { Figures } from "./ui/Figures";
import { NoticeBoard } from "./ui/NoticeBoard";
import { Panel } from "./ui/Panel";
import { NoticeReader } from "./ui/Reader";
import { Rescue } from "./ui/Rescue";
import { segmentName, SegmentPicker } from "./ui/SegmentPicker";
import { Talk } from "./ui/Talk";
import { replaySafe } from "./ui/safe";
import { type Theme, ThemeButton, useTheme } from "./ui/Theme";
import { Timeline } from "./ui/Timeline";
import { ARRIVE_MS, DIVE_MS, useDive, useIdle } from "./ui/useMotion";
import { usePlayer } from "./ui/usePlayer";
import { buses, people, percent, sentence, shortClause } from "./ui/words";

const IDS = Object.keys(STORIES) as IncidentId[];

interface Loaded {
  base: BaseData;
  routes: Map<string, Route>;
  day: Day;
  /** 自己点断时才有 */
  sandbox: Sandbox | null;
  /** 90 秒故事时才有 */
  talk: TalkDays | null;
}

const TALK_SLUG = "talk";

/** 网址后面可以写日期或哪一段，直接打开。例如 #2026-12-08、#pick/KJ14-KJ15。没有写就打开「自己点断」。 */
const slugFromUrl = (): string => window.location.hash.slice(1);

/** 四场真实断线读过就留着；自己点断的每次重算，很快 */
function makeLoader() {
  const common = (async () => {
    const [base, routes] = await Promise.all([loadBase(readBundled), readBundled("lines.geojson").then(parseRoutes)]);
    // 地图上的地名用同一套字体，要先准备好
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
  const [load] = useState(makeLoader);
  const latest = useRef("");
  /** 从整个半岛飞进来，只在第一次 */
  const [arrived, setArrived] = useState(false);
  const onArrive = useCallback(() => setArrived(true), []);
  /** 按钮点进故事的，马上开始播；用网址打开的，等讲的人按 */
  const clicked = useRef(false);

  const open = useCallback(
    (slug: string) => {
      latest.current = slug;
      load(slug).then(
        (loaded) => {
          if (latest.current === slug) setData(loaded); // 连点两场时，只显示最后点的
        },
        (e: unknown) => {
          console.error(e); // 细节给开发的人看
          setError(true);
        },
      );
    },
    [load],
  );
  useEffect(() => {
    open(slugFromUrl());
    const onHash = () => open(slugFromUrl()); // 浏览器的后退键
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [open]);

  if (error) return <p className="failed">The data did not load. Please reload the page.</p>;
  if (!data) return null;
  const go = (slug: string) => {
    clicked.current = slug === TALK_SLUG;
    window.location.hash = slug;
  };
  // 画面出错时不能只剩黑屏；换一场就再试一次
  return (
    <Rescue page={data.talk ? TALK_SLUG : data.day.key} onBack={() => go(PICKING.slug)}>
      {data.talk ? (
        <Talk net={data.base.net} routes={data.routes} days={data.talk} theme={theme} autoplay={clicked.current} onLeave={() => go(PICKING.slug)} />
      ) : (
        <Replay {...data} theme={theme} onOpen={go} landed={arrived} onArrive={onArrive} />
      )}
    </Rescue>
  );
}

/** 屏幕窄时，面板会盖住画面，所以先收起来 */
const roomForPanel = () => window.innerWidth >= 900;

interface ReplayProps extends Loaded {
  theme: Theme;
  onOpen: (slug: string) => void;
  /** 这次打开网页，飞进 KL 过了没有 */
  landed: boolean;
  onArrive: () => void;
}

function Replay({ base: { net }, routes, day, sandbox, theme, onOpen, landed, onArrive }: ReplayProps) {
  // 用户要求减少动画时，不俯冲，停住时也不流动
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const picking = day.closed.size === 0;
  const lastStart = day.chapters.at(-1)!.start;
  const duration = durationOf(day.chapters);
  // 打开时停在人最多的那一刻，要看经过才按播放
  const opening = picking ? 0 : openingOf(day.chapters);
  const player = usePlayer(duration, opening);
  const { t, playing, play, pause, seek } = player;
  const [ready, setReady] = useState(false);
  /** 第一次打开，从整个半岛飞进来；之后换场只从 KL 俯冲 */
  const arrived = still || landed;
  const dive = ease(useDive(day.key, ready, still || (picking && arrived), arrived ? DIVE_MS : ARRIVE_MS));
  useEffect(() => {
    if (dive === 1) onArrive();
  }, [dive, onArrive]);
  const idle = useIdle(ready && !playing && !still);

  const [changed, setChanged] = useState<Readonly<Record<string, Settings>>>({});
  const settings = changed[day.key] ?? day.defaults;
  const [open, setOpen] = useState(roomForPanel);
  const moment = useMemo(() => frameAt(t, day.chapters, day.notices, settings.durationMin), [t, day, settings.durationMin]);
  const frame = useMemo(() => ({ ...moment, idle, fly: Math.min(moment.fly, dive), far: arrived ? moment.far : Math.max(moment.far, 1 - dive) }), [moment, idle, dive, arrived]);
  const { noticeMinute } = frame;
  const status = useMemo(() => (noticeMinute === null ? null : statusAt(day.notices, noticeMinute)), [day, noticeMinute]);
  const peak = useMemo(() => day.peak(settings), [day, settings]);
  const dispatch = useMemo(() => day.dispatch(settings), [day, settings]);
  /** 选单里选的那一段 */
  const [preview, setPreview] = useState<string | null>(null);
  /** 滑鼠经过的那一段：只在地图上亮起来，不改右边的选单，不然去按按钮的路上就会被改掉 */
  const [hover, setHover] = useState<string | null>(null);
  const pointed = picking ? (hover ?? preview) : null;
  const { busCycleMin, trainEveryMin } = settings;
  const live = useMemo(
    () => ({ peak, plan: dispatch.plan, busCycleMin, trainEveryMin, status, preview: pointed }),
    [peak, dispatch, busCycleMin, trainEveryMin, status, pointed],
  );

  const onReady = useCallback(() => setReady(true), []);
  const shown = useRef(day.key);
  useEffect(() => {
    if (shown.current === day.key) return;
    shown.current = day.key;
    pause();
    seek(opening); // 换一场就停在那一场的高峰
  }, [day, opening, pause, seek]);

  const dispatching = frame.kind === "dispatch";
  const own = sandbox !== null && !picking; // 自己点断的，面板一直开着，马上看到要几辆
  /** 从放人那一章开始，右边就有派车面板 */
  const panelFrom = day.chapters.find((c) => c.kind === "setdown" || c.kind === "dispatch")?.start ?? 0;
  const showPanel = open && !picking && (own || t >= panelFrom);
  const showBoard = open && status !== null;
  const showPicker = open && picking;
  const anyPanel = showPanel || showBoard || showPicker;
  // 面板打开时，画面让开几成
  const room = !anyPanel ? 0 : own || status || picking || day.notices.length > 0 ? 1 : clamp01(t - panelFrom);
  const openSection = (a: string, b: string) => onOpen(`${PICKING.slug}/${a}-${b}`);
  const cut = (track: string) => {
    setPreview(track);
    setHover(null);
    openSection(...net.tracks.get(track)!);
  };
  const pickerFor = (track: string | null) =>
    sandbox && <SegmentPicker done={own} net={net} routes={routes} warnings={sandbox.warnings} track={track} onPreview={setPreview} onCut={cut} />;
  const toBuses = () => {
    if (!roomForPanel()) setOpen(false); // 手机上面板会盖住地图
    seek(still ? lastStart + 6 : lastStart); // 不要动画的人，停在巴士正在跑的那一刻
    if (!still) play();
  };
  const change = (next: Settings) => {
    setChanged((all) => ({ ...all, [day.key]: next }));
    const owned = (s: Settings) => s.buses.reduce((n, b) => n + b.count, 0);
    if (owned(next) === 0 || owned(next) === owned(settings) || !roomForPanel()) return;
    // 改了巴士数量，就马上看巴士开出去。已经在跑的话不打断。
    if (dispatching && busesOut(dispatch.plan, frame.busMinute) > 0) return;
    if (day.dispatch(next).plan.steps.some((s) => [...s.buses.values()].some((n) => n > 0))) toBuses();
    else if (!dispatching) seek(lastStart + 4); // 一辆都用不到，画面会写明原因
  };
  const openPanel = () => {
    setOpen(true);
    if (!status && !sandbox && t < panelFrom) seek(opening);
  };

  return (
    <main data-ready={ready || undefined} data-arrived={arrived || undefined} className={anyPanel ? "with-panel" : undefined}>
      <Scene
        net={net}
        routes={routes}
        day={day}
        live={live}
        frame={frame}
        tone={theme.tone}
        safe={replaySafe}
        room={room}
        picking={picking ? { name: pointed && segmentName(net, pointed), onPoint: setHover, onPick: cut } : null}
        onReady={onReady}
      />
      <nav className="days" aria-label="Choose a disruption">
        <span className="brand">LineBreak KL</span>
        {[PICKING, ...IDS.map((id) => STORIES[id])].map(({ slug, date }) => (
          <Fragment key={slug}>
          <button type="button" aria-current={(sandbox ? PICKING.slug : day.story.slug) === slug ? "true" : undefined} onClick={() => onOpen(slug)}>
            {date}
          </button>
          {slug === PICKING.slug && <><i className="divider" /><span className="replays">Past disruptions</span></>}
          </Fragment>
        ))}
        <button type="button" className="to-talk" onClick={() => onOpen(TALK_SLUG)}>
          <svg viewBox="0 0 11 12" aria-hidden="true"><path d="M0 0l11 6-11 6z" /></svg>90-second story
        </button>
        <span className="simulated">Simulation<span className="more">, not live</span></span>
        <ThemeButton {...theme} />
      </nav>
      <div className="words">
        <Caption frame={frame} day={day} peak={peak} dispatch={dispatch} settings={settings} status={status} panel={showPanel} />
        {!picking && <Timeline player={player} chapters={day.chapters} index={frame.index} />}
        <div className="foot">
          <Legend day={day} frame={frame} />
          <About key={day.key} day={day} settings={settings} />
        </div>
        <p className="credit">Student project, not affiliated with Rapid KL. Map © OpenStreetMap, OpenFreeMap. Data: data.gov.my</p>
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
          {own && pickerFor(day.closed.size === 1 ? [...day.closed][0]! : null)}
        </Panel>
      )}
      {showPicker && (
        <aside className="panel" aria-label="Choose a track">
          <div className="answer">
            <h2>Which segment to cut?</h2>
            <button type="button" className="close" onClick={() => setOpen(false)}>Close</button>
            <p>Click a track on the map, or choose one here.</p>
          </div>
          {pickerFor(preview)}
          <NoticeReader onConfirm={(section) => openSection(...section)} />
        </aside>
      )}
      {showBoard && <NoticeBoard status={status} sources={day.sources} onClose={() => setOpen(false)} />}
      {!anyPanel && (
        <button type="button" className="open-panel" onClick={openPanel}>{status ? "View notices" : picking ? "Choose from a list" : "Dispatch panel"}</button>
      )}
    </main>
  );
}

interface CaptionProps {
  frame: Frame;
  day: Day;
  peak: Peak;
  dispatch: Dispatch;
  settings: Settings;
  status: Status | null;
  /** 面板开着，警告已经在那里了 */
  panel: boolean;
}

function Caption(props: CaptionProps) {
  const [title, first, second] = captionOf(props);
  return (
    <header>
      <h1>{title}</h1>
      <p>{first}{second && <> <br />{second}</>}</p>
      {props.day.id === "X" && !props.panel && props.day.story.warnings.map((w) => <p key={w} className="data-warning">{w}</p>)}
    </header>
  );
}

const Clock = ({ minute }: { minute: number }) => <time><Figures>{clockText(minute)}</Figures></time>;

function captionOf({ frame, day, peak, dispatch: { plan }, settings, status }: CaptionProps): [ReactNode, ReactNode, ReactNode?] {
  const { story } = day;
  const sandbox = day.id === "X";
  switch (frame.kind) {
    case "usual": {
      if (sandbox) return [story.usual.title, "Click a track to see who needs a shuttle, who can switch lines, and how many buses it takes.", "Drag to move the map, scroll to zoom."];
      const aboard = Math.round([...day.usual.values()].reduce((a, b) => a + b, 0) / 1000) * 1000;
      return [story.usual.title, `${story.usual.when}, about ${people(aboard)} people are on trains.`];
    }
    case "break":
      return [story.broken.title, ...story.broken.lines];
    case "notices":
      return noticeCaption(status!, story.broken.title);
    case "setdown": {
      const turnbacks = peak.pillars.filter((p) => p.turnback).length;
      const total = peak.pillars.reduce((n, p) => n + Math.round(p.people), 0); // 跟柱子上的数字加起来一样
      return [
        <><Clock minute={story.startMin + Math.max(0, frame.minute)} />, whole trains emptied</>,
        `${sandbox ? `${story.broken.title}. ` : ""}Trains turn back at each end of the break, and everyone has to get off.`,
        turnbacks === peak.pillars.length
          ? `${people(sandbox ? total : Math.round(total / 100) * 100)} people need to cross this hour. ${settings.trainEveryMin === null ? "There is no shuttle train." : `One shuttle train holds ${settings.trainCapacity}.`}`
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
          ? `Trains turn back at each end and empty out. A shuttle train every ${settings.trainEveryMin} min is also carrying people across.`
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
  return [<>{time}, {heading}</>, `${inEnglish(latest.what)}.`, latest.note && `${inEnglish(latest.note)}.`];
}

/** 颜色跟画面一样：红是断口，橙是在等的人，蓝是改搭其他线，绿是巴士 */
function Legend({ day, frame: { kind } }: { day: Day; frame: Frame }) {
  const after = kind !== "usual" && kind !== "notices";
  return (
    <ul className="legend">
      <li><i className="dot riding" />1 dot = {PEOPLE_PER_DOT} people</li>
      {after && kind !== "break" && <li><i className="bar waiting" />Still waiting</li>}
      {after && kind !== "break" && kind !== "dispatch" && day.shuttle?.crosses && <li><i className="bar carried" />Carried by shuttle train</li>}
      {after && day.totals.reroute > 0 && <li><i className="dot rerouted" />Switching lines</li>}
      {kind === "dispatch" && <li><svg className="bus-icon" viewBox="0 0 22 12" aria-hidden="true"><path d="M1 2.2Q1 1 2.2 1h16.2q1.3 0 1.7 1.3l.9 3.2V9.5H1z" /><path className="hole" d="M3 3h3.4v2.8H3zm4.6 0H11v2.8H7.6zm4.6 0h3.4v2.8h-3.4zm4.6 0h1.7l.9 2.8h-2.6z" /><circle cx="5.5" cy="9.7" r="1.8" /><circle cx="16.5" cy="9.7" r="1.8" /></svg>Bus, faded when empty</li>}
      {day.missingLines.includes("SA") && <li className="missing">Grey line: Shah Alam, no data that day</li>}
    </ul>
  );
}
