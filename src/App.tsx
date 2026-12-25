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
import { clockText, durationOf, type Frame, frameAt } from "./story/timeline";
import { NoticeBoard } from "./ui/NoticeBoard";
import { Panel } from "./ui/Panel";
import { NoticeReader } from "./ui/Reader";
import { segmentName, SegmentPicker } from "./ui/SegmentPicker";
import { Talk } from "./ui/Talk";
import { Timeline } from "./ui/Timeline";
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
  // 用户要求减少动画时，不自动播放，直接给看断线后的画面
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const picking = day.closed.size === 0;
  const lastStart = day.chapters.at(-1)!.start;
  const duration = durationOf(day.chapters);
  const opening = still && !picking ? lastStart - 0.1 : 0;
  const player = usePlayer(duration, opening);
  const { t, play, seek } = player;

  const [changed, setChanged] = useState<Readonly<Record<string, Settings>>>({});
  const settings = changed[day.key] ?? day.defaults;
  const [open, setOpen] = useState(roomForPanel);
  const frame = useMemo(() => frameAt(t, day.chapters, day.notices, settings.durationMin), [t, day, settings.durationMin]);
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

  const [ready, setReady] = useState(false);
  const started = useRef<string>(null);
  const onReady = useCallback(() => setReady(true), []);
  useEffect(() => {
    if (!ready || started.current === day.key) return;
    const first = started.current === null;
    started.current = day.key;
    if (!first) seek(opening); // 换一场就从头来
    if (!still) play();
  }, [ready, day, opening, still, seek, play]);

  const dispatching = frame.kind === "dispatch";
  const own = sandbox !== null && !picking; // 自己点断的，面板一直开着，马上看到要几辆
  const showPanel = open && (dispatching || own);
  const showBoard = open && status !== null;
  const showPicker = open && picking;
  const anyPanel = showPanel || showBoard || showPicker;
  // 面板打开时，画面让开几成
  const room = !anyPanel ? 0 : picking ? 1 : own || status ? frame.fly : frame.replay > 0 ? 1 - frame.replay : 1;
  const openSection = (a: string, b: string) => onOpen(`${PICKING.slug}/${a}-${b}`);
  const cut = (track: string) => {
    setPreview(track);
    openSection(...net.tracks.get(track)!);
  };
  const pickerFor = (track: string | null) =>
    sandbox && <SegmentPicker done={own} net={net} routes={routes} warnings={sandbox.warnings} track={track} onPreview={setPreview} onCut={cut} />;
  const openPanel = () => {
    setOpen(true);
    if (dispatching || status || sandbox) return;
    if (still) seek(duration);
    else {
      seek(lastStart);
      play();
    }
  };

  return (
    <main data-ready={ready || undefined} className={anyPanel ? "with-panel" : undefined}>
      <Scene
        net={net}
        routes={routes}
        day={day}
        live={live}
        frame={frame}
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
      </nav>
      <div className="words">
        <Caption frame={frame} day={day} peak={peak} dispatch={dispatch} settings={settings} status={status} panel={showPanel} />
        {!picking && <Timeline player={player} chapters={day.chapters} index={frame.index} />}
        <Notes day={day} settings={settings} frame={frame} />
      </div>
      {showPanel && (
        <Panel
          day={day}
          stations={peak.pillars}
          settings={settings}
          dispatch={dispatch}
          minute={frame.busMinute}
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
        "列车在断口两端掉头，车上的人全部要下车。",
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
          `绿色是改搭其他线的人，这一小时 ${people(perHour)} 人，多花不超过 15 分钟。`,
          day.totals.bridge > 0 ? undefined : "所以这一段断了，不用派巴士。",
        ];
      }
      return [
        "有路可转，和没路可转",
        `绿色是改搭其他线的人。当天有路可转的行程少了 ${percent(-day.change.reroute)}，没路可转的少了 ${percent(-day.change.bridge)}。`,
        story.warnings[0],
      ];
    case "dispatch": {
      const now = settings.buses[0]!.count;
      const later = settings.buses.slice(1).reduce((n, b) => n + b.count, 0);
      const none = now === 0 && later === 0;
      const unknown = day.knownBuses === null && none && !sandbox;
      return [
        <><time>{clockText(story.startMin + frame.busMinute)}</time>，{shortText(plan, day.trusted)}</>,
        unknown ? "当天有没有巴士，公告里找不到。先看没有巴士会怎样。" : none && plan.busesNeeded.max === 0 ? (day.trusted ? "接驳列车载得完这一段的人。" : "照现有的资料，接驳列车载得完，但人数偏少。") : none ? "还没有巴士。填上手上有几辆，画面会马上变。" : `${story.ifSent} ${now} 辆巴士${later > 0 ? `，再等晚到的 ${later} 辆` : ""}。`,
        "人柱只算还在等的人，缺几辆看最忙的时候。",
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

function Notes({ day, settings: s, frame }: { day: Day; settings: Settings; frame: Frame }) {
  const { story, shuttle } = day;
  const dispatching = frame.kind === "dispatch";
  const assumed = [
    shuttle?.crosses && (s.trainEveryMin === null ? "没有接驳列车" : `接驳列车 ${s.trainEveryMin} 分钟一班、一列 ${s.trainCapacity} 人`),
    `往市中心的人占 ${percent(s.cityShare)}`,
    dispatching ? `巴士来回 ${s.busCycleMin} 分钟、一辆 ${s.busSeats} 人` : frame.kind === "setdown" && "掉头的列车照平常的班次",
    "每小时比例用 KTM 2025",
  ].filter(Boolean);
  return (
    <footer>
      <ul className="legend">
        <li><i className="dot riding" />一个光点 = {PEOPLE_PER_DOT} 人</li>
        {frame.kind === "reroute" && <li><i className="dot rerouted" />改搭其他线的人</li>}
        {frame.kind !== "notices" && frame.kind !== "usual" && <li><i className="dot waiting" />还在等车</li>}
        {!dispatching && frame.kind !== "usual" && shuttle?.crosses && <li><i className="dot carried" />接驳列车载走</li>}
        {dispatching && <li><i className="dot bus" />一个方块 = 1 辆巴士，淡色是空车</li>}
      </ul>
      <p>
        模拟，不是实时人数，人柱从 {clockText(story.startMin)} 算起。{day.id === "X" && "人数是平常工作日。"}假设：{assumed.join("，")}。
        Putrajaya 线资料不齐，那里的人数偏少。
        {day.missingLines.includes("SA") && "这一天没有 Shah Alam 线的资料，画成灰色。"}
      </p>
      <p>
        资料：data.gov.my（Rapid Rail 站到站、GTFS、KTM Komuter，CC BY 4.0），Rapid KL 公告。地图 © OpenStreetMap、OpenFreeMap。
        学生项目，跟 Rapid KL 和 Prasarana 没有关系。
      </p>
    </footer>
  );
}
