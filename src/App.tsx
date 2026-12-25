import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readBundled } from "./data/bundled";
import { type BaseData, loadBase } from "./data/load";
import type { IncidentId } from "./engine/scenarios";
import { parseRoutes, type Route } from "./scene/geometry";
import { PEOPLE_PER_DOT } from "./scene/pillars";
import { Scene } from "./scene/Scene";
import { type Day, type Dispatch, loadDay, loadSandbox, type Peak, type Sandbox, type Settings } from "./story/incident";
import { type Status, statusAt } from "./story/notices";
import { isSandboxSlug, PICKING, sectionFromSlug } from "./story/sandbox";
import { STORIES } from "./story/stories";
import type { TalkDays } from "./story/talk";
import { clamp01, clockText, durationOf, ease, type Frame, frameAt, openingOf, waitingAt } from "./story/timeline";
import { About } from "./ui/About";
import { NoticeBoard } from "./ui/NoticeBoard";
import { Panel } from "./ui/Panel";
import { NoticeReader } from "./ui/Reader";
import { segmentName, SegmentPicker } from "./ui/SegmentPicker";
import { Talk } from "./ui/Talk";
import { replaySafe } from "./ui/safe";
import { Timeline } from "./ui/Timeline";
import { useDive, useIdle } from "./ui/useMotion";
import { usePlayer } from "./ui/usePlayer";
import { people, percent, shortText } from "./ui/words";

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

/** 网址后面可以写日期或哪一段，直接打开。例如 #2026-12-08、#pick/KJ14-KJ15 */
const slugFromUrl = (): string => window.location.hash.slice(1);

/** 四场真实断线读过就留着；自己点断的每次重算，很快 */
function makeLoader() {
  const common = (async () => {
    const [base, routes] = await Promise.all([loadBase(readBundled), readBundled("lines.geojson").then(parseRoutes)]);
    return { base, routes };
  })();
  const days = new Map<IncidentId, Promise<Day>>();
  let sandbox: Promise<Sandbox> | undefined;
  return async (slug: string): Promise<Loaded> => {
    const { base, routes } = await common;
    if (isSandboxSlug(slug)) {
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
    return { base, routes, talk: null, sandbox: null, day: await dayOf(IDS.find((i) => STORIES[i].slug === slug) ?? "A") };
  };
}

export function App() {
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const [load] = useState(makeLoader);
  const latest = useRef("");

  const open = useCallback(
    (slug: string) => {
      latest.current = slug;
      load(slug).then(
        (loaded) => {
          if (latest.current === slug) setData(loaded); // 连点两场时，只显示最后点的
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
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

  if (error) return <p className="failed">资料读不到：{error}。请重新打开网页。</p>;
  if (!data) return null;
  const go = (slug: string) => (window.location.hash = slug);
  if (data.talk) return <Talk net={data.base.net} routes={data.routes} days={data.talk} onLeave={() => go(STORIES.A.slug)} />;
  return <Replay {...data} onOpen={go} />;
}

/** 屏幕窄时，面板会盖住画面，所以先收起来 */
const roomForPanel = () => window.innerWidth >= 900;

function Replay({ base: { net }, routes, day, sandbox, onOpen }: Loaded & { onOpen: (slug: string) => void }) {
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
  const dive = ease(useDive(day.key, ready, still || picking));
  const idle = useIdle(ready && !playing && !still);

  const [changed, setChanged] = useState<Readonly<Record<string, Settings>>>({});
  const settings = changed[day.key] ?? day.defaults;
  const [open, setOpen] = useState(roomForPanel);
  const moment = useMemo(() => frameAt(t, day.chapters, day.notices, settings.durationMin), [t, day, settings.durationMin]);
  const frame = useMemo(() => ({ ...moment, idle, fly: Math.min(moment.fly, dive) }), [moment, idle, dive]);
  const { noticeMinute } = frame;
  const status = useMemo(() => (noticeMinute === null ? null : statusAt(day.notices, noticeMinute)), [day, noticeMinute]);
  const peak = useMemo(() => day.peak(settings), [day, settings]);
  const dispatch = useMemo(() => day.dispatch(settings), [day, settings]);
  /** 地图上指着的，或选单里选的那一段 */
  const [preview, setPreview] = useState<string | null>(null);
  const { busCycleMin, trainEveryMin } = settings;
  const live = useMemo(
    () => ({ peak, plan: dispatch.plan, busCycleMin, trainEveryMin, status, preview: picking ? preview : null }),
    [peak, dispatch, busCycleMin, trainEveryMin, status, picking, preview],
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
    openSection(...net.tracks.get(track)!);
  };
  const pickerFor = (track: string | null) =>
    sandbox && <SegmentPicker done={own} net={net} routes={routes} warnings={sandbox.warnings} track={track} onPreview={setPreview} onCut={cut} />;
  const toBuses = () => {
    seek(still ? duration : lastStart);
    if (!still) play();
  };
  const openPanel = () => {
    setOpen(true);
    if (!status && !sandbox && t < panelFrom) seek(opening);
  };

  return (
    <main data-ready={ready || undefined} className={anyPanel ? "with-panel" : undefined}>
      <Scene
        net={net}
        routes={routes}
        day={day}
        live={live}
        frame={frame}
        safe={replaySafe}
        room={room}
        picking={picking ? { name: preview && segmentName(net, preview), onPoint: (track) => track && setPreview(track), onPick: cut } : null}
        onReady={onReady}
      />
      <nav className="days" aria-label="选哪一场断线">
        {[...IDS.map((id) => STORIES[id]), PICKING].map(({ slug, date }) => (
          <button key={slug} type="button" aria-current={(sandbox ? PICKING.slug : day.story.slug) === slug ? "true" : undefined} onClick={() => onOpen(slug)}>
            {date}
          </button>
        ))}
        <button type="button" className="to-talk" onClick={() => onOpen(TALK_SLUG)}>90 秒故事</button>
        <span className="simulated">模拟，不是实时</span>
      </nav>
      <div className="words">
        <Caption frame={frame} day={day} peak={peak} dispatch={dispatch} settings={settings} status={status} panel={showPanel} />
        {!picking && <Timeline player={player} chapters={day.chapters} index={frame.index} />}
        <div className="foot">
          <Legend day={day} frame={frame} />
          <About day={day} settings={settings} />
        </div>
        <p className="credit">学生项目，跟 Rapid KL 没有关系。地图 © OpenStreetMap、OpenFreeMap，资料 data.gov.my</p>
      </div>
      {showPanel && (
        <Panel
          day={day}
          stations={peak.pillars}
          settings={settings}
          dispatch={dispatch}
          minute={dispatching ? frame.busMinute : null}
          onBuses={toBuses}
          onChange={(s) => setChanged((all) => ({ ...all, [day.key]: s }))}
          onClose={() => setOpen(false)}
        >
          {own && pickerFor(day.closed.size === 1 ? [...day.closed][0]! : null)}
        </Panel>
      )}
      {showPicker && (
        <aside className="panel" aria-label="选一段轨道">
          <div className="answer">
            <h2>点断哪一段？</h2>
            <button type="button" className="close" onClick={() => setOpen(false)}>收起</button>
            <p>直接点地图上的轨道，或者从这里选。</p>
          </div>
          {pickerFor(preview)}
          <NoticeReader onConfirm={(section) => openSection(...section)} />
        </aside>
      )}
      {showBoard && <NoticeBoard status={status} sources={day.sources} onClose={() => setOpen(false)} />}
      {!anyPanel && (
        <button type="button" className="open-panel" onClick={openPanel}>{status ? "看公告" : picking ? "从选单选" : "派车面板"}</button>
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
      <p>{first}{second && <><br />{second}</>}</p>
      {props.day.id === "X" && !props.panel && props.day.story.warnings.map((w) => <p key={w} className="data-warning">{w}</p>)}
    </header>
  );
}

function captionOf({ frame, day, peak, dispatch: { plan }, settings, status }: CaptionProps): [ReactNode, ReactNode, ReactNode?] {
  const { story } = day;
  const sandbox = day.id === "X";
  switch (frame.kind) {
    case "usual": {
      if (sandbox) return [story.usual.title, "点一段轨道，看看谁要接驳、谁能转线、要几辆巴士。", "拖动可以移动地图，滚轮可以放大。"];
      const aboard = Math.round([...day.usual.values()].reduce((a, b) => a + b, 0) / 1000) * 1000;
      return [story.usual.title, `${story.usual.when}，大约 ${people(aboard)} 人在车上。`];
    }
    case "break":
      return [story.broken.title, ...story.broken.lines];
    case "notices":
      return noticeCaption(status!, story.broken.title);
    case "setdown": {
      const turnbacks = peak.pillars.filter((p) => p.turnback).length;
      const total = peak.pillars.reduce((n, p) => n + p.people, 0);
      return [
        <><time>{clockText(story.startMin + Math.max(0, frame.minute))}</time>，整车人被放下来</>,
        `${sandbox ? `${story.broken.title}。` : ""}列车在断口两端掉头，车上的人全部要下车。`,
        turnbacks === peak.pillars.length
          ? `这一小时有 ${people(sandbox ? total : Math.round(total / 100) * 100)} 人要过这一段${settings.trainEveryMin === null ? "，没有接驳列车" : `，一列接驳列车只载 ${settings.trainCapacity} 人`}。`
          : `这${"零一两三四"[turnbacks]}个站只占进站人数的 ${percent(day.entryShare)}，却占接驳需求的 ${percent(peak.demandShare)}。`,
      ];
    }
    case "reroute":
      if (!day.change) {
        const perHour = day.totals.reroute * day.hourShare[Math.floor(story.startMin / 60)]!;
        return [
          day.totals.bridge > 0 ? "有路可转的人" : "大家都有路可转",
          `蓝色是改搭其他线的人，这一小时 ${people(perHour)} 人，多花不超过 15 分钟。`,
          day.totals.bridge > 0 ? undefined : "所以这一段断了，不用派巴士。",
        ];
      }
      return [
        "有路可转，和没路可转",
        `蓝色是改搭其他线的人。当天有路可转的行程少了 ${percent(-day.change.reroute)}，没路可转的少了 ${percent(-day.change.bridge)}。`,
        story.warnings[0],
      ];
    case "dispatch": {
      const now = settings.buses[0]!.count;
      const later = settings.buses.slice(1).reduce((n, b) => n + b.count, 0);
      const waiting = Math.round(peak.pillars.reduce((n, p) => n + waitingAt(plan, p.gate, frame.busMinute), 0));
      const short = shortText(plan, day.trusted);
      const before = plan.steps.some((x) => x.at < frame.busMinute && [...x.backlog.values()].some((n) => n >= 0.5));
      const sent = now + later === 0
        ? day.knownBuses === null && !sandbox ? "当天有没有巴士，公告里找不到，所以先看没有巴士会怎样。" : "现在当作没有巴士。"
        : `${story.ifSent} ${now} 辆巴士${later > 0 ? `，再等晚到的 ${later} 辆` : ""}。`;
      return [
        <><time>{clockText(story.startMin + frame.busMinute)}</time>，{waiting > 0 ? `还有 ${people(waiting)} 人在等` : before ? "没有人在等了" : "还没有人在等"}</>,
        `${sent}${/^(还差|最多)/.test(short) ? `最忙时${short}。` : `${short}。`}`,
        day.shuttle?.crosses && settings.trainEveryMin !== null
          ? `列车过不去，在两端折返放人。接驳列车 ${settings.trainEveryMin} 分钟一班，也在把人载走。`
          : "列车过不去，在两端折返放人，只有巴士能载他们过去。",
      ];
    }
  }
}

function noticeCaption({ mode, shown, claims }: Status, before: string): [ReactNode, ReactNode, ReactNode?] {
  const latest = shown.at(-1);
  if (!latest) return [before, "官方公告一份接一份，说法一直在改。"];
  const time = <time>{clockText(latest.minute)}</time>;
  if (claims) {
    return [<>{time}，官方说法互相矛盾</>, `${clockText(claims[0].minute)} 说已经恢复，${clockText(claims[1].minute)} 说列车还在两端掉头。`, "我们不知道哪一份对，所以两份都留着。"];
  }
  const heading = { none: "", slow: "列车变慢", split: "列车在两端掉头", conflict: "", restored: "恢复" }[mode];
  return [<>{time}，{heading}</>, `${latest.what}。`, latest.note && `${latest.note}。`];
}

/** 颜色跟画面一样：红是断口，橙是在等的人，蓝是改搭其他线，绿是巴士 */
function Legend({ day, frame: { kind } }: { day: Day; frame: Frame }) {
  const after = kind !== "usual" && kind !== "notices";
  return (
    <ul className="legend">
      <li><i className="dot riding" />一点 = {PEOPLE_PER_DOT} 人</li>
      {after && kind !== "break" && <li><i className="bar waiting" />还在等的人</li>}
      {after && kind !== "break" && kind !== "dispatch" && day.shuttle?.crosses && <li><i className="bar carried" />接驳列车载走</li>}
      {after && day.totals.reroute > 0 && <li><i className="dot rerouted" />改搭其他线</li>}
      {kind === "dispatch" && <li><i className="dot bus" />巴士，淡色是空车</li>}
      {day.missingLines.includes("SA") && <li className="missing">灰线是 Shah Alam 线，这一天没有资料</li>}
    </ul>
  );
}
