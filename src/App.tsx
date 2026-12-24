import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readBundled } from "./data/bundled";
import { type BaseData, loadBase } from "./data/load";
import type { IncidentId } from "./engine/scenarios";
import { parseRoutes, type Route } from "./scene/geometry";
import { PEOPLE_PER_DOT } from "./scene/pillars";
import { Scene } from "./scene/Scene";
import { type Day, type Dispatch, loadDay, type Peak, type Settings } from "./story/incident";
import { type Status, statusAt } from "./story/notices";
import { STORIES } from "./story/stories";
import { clockText, durationOf, type Frame, frameAt } from "./story/timeline";
import { NoticeBoard } from "./ui/NoticeBoard";
import { Panel } from "./ui/Panel";
import { Timeline } from "./ui/Timeline";
import { usePlayer } from "./ui/usePlayer";
import { people, percent, shortText } from "./ui/words";

const IDS = Object.keys(STORIES) as IncidentId[];
/** 网址后面可以写日期，直接打开那一场 */
const idFromUrl = (): IncidentId => IDS.find((id) => STORIES[id].slug === window.location.hash.slice(1)) ?? "A";

interface Loaded {
  base: BaseData;
  routes: Map<string, Route>;
  day: Day;
}

export function App() {
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const days = useRef(new Map<IncidentId, Promise<Day>>());
  const latest = useRef<IncidentId>("A");

  const open = useCallback((id: IncidentId, loaded: Promise<{ base: BaseData; routes: Map<string, Route> }>) => {
    latest.current = id;
    loaded
      .then(async ({ base, routes }) => {
        let day = days.current.get(id);
        if (!day) days.current.set(id, (day = loadDay(base, readBundled, id)));
        const ready = await day;
        if (latest.current === id) setData({ base, routes, day: ready }); // 连点两场时，只显示最后点的
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(() => {
    const load = async () => ({ base: await loadBase(readBundled), routes: parseRoutes(await readBundled("lines.geojson")) });
    open(idFromUrl(), load());
  }, [open]);

  if (error) return <p className="failed">资料读不到：{error}。请重新打开网页。</p>;
  if (!data) return null;
  const choose = (id: IncidentId) => {
    window.history.replaceState(null, "", `#${STORIES[id].slug}`);
    open(id, Promise.resolve(data));
  };
  return <Replay {...data} onChoose={choose} />;
}

/** 屏幕窄时，面板会盖住画面，所以先收起来 */
const roomForPanel = () => window.innerWidth >= 900;

function Replay({ base: { net }, routes, day, onChoose }: Loaded & { onChoose: (id: IncidentId) => void }) {
  // 用户要求减少动画时，不自动播放，直接给看断线后的画面
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const dispatchStart = day.chapters.at(-1)!.start;
  const duration = durationOf(day.chapters);
  const opening = still ? dispatchStart - 0.1 : 0;
  const player = usePlayer(duration, opening);
  const { t, play, seek } = player;

  const [changed, setChanged] = useState<Partial<Record<IncidentId, Settings>>>({});
  const settings = changed[day.id] ?? day.defaults;
  const [open, setOpen] = useState(roomForPanel);
  const frame = useMemo(() => frameAt(t, day.chapters, day.notices, settings.durationMin), [t, day, settings.durationMin]);
  const { noticeMinute } = frame;
  const status = useMemo(() => (noticeMinute === null ? null : statusAt(day.notices, noticeMinute)), [day, noticeMinute]);
  const peak = useMemo(() => day.peak(settings), [day, settings]);
  const dispatch = useMemo(() => day.dispatch(settings), [day, settings]);
  const live = useMemo(
    () => ({ peak, plan: dispatch.plan, busCycleMin: settings.busCycleMin, status }),
    [peak, dispatch, settings.busCycleMin, status],
  );

  const [ready, setReady] = useState(false);
  const started = useRef<IncidentId>(null);
  const onReady = useCallback(() => setReady(true), []);
  useEffect(() => {
    if (!ready || started.current === day.id) return;
    const first = started.current === null;
    started.current = day.id;
    if (!first) seek(opening); // 换一场就从头来
    if (!still) play();
  }, [ready, day, opening, still, seek, play]);

  const dispatching = frame.kind === "dispatch";
  const showPanel = open && dispatching;
  const showBoard = open && status !== null;
  const openPanel = () => {
    setOpen(true);
    if (dispatching || status) return;
    if (still) seek(duration);
    else {
      seek(dispatchStart);
      play();
    }
  };

  return (
    <main data-ready={ready || undefined} className={showPanel || showBoard ? "with-panel" : undefined}>
      <Scene net={net} routes={routes} day={day} live={live} frame={frame} panel={showPanel || showBoard} onReady={onReady} />
      <nav className="days" aria-label="四场真实断线">
        {IDS.map((id) => (
          <button key={id} type="button" aria-current={id === day.id ? "true" : undefined} onClick={() => onChoose(id)}>
            {STORIES[id].date}
          </button>
        ))}
      </nav>
      <div className="words">
        <Caption frame={frame} day={day} peak={peak} dispatch={dispatch} settings={settings} status={status} />
        <Timeline player={player} chapters={day.chapters} index={frame.index} />
        <Notes day={day} settings={settings} frame={frame} />
      </div>
      {showPanel && (
        <Panel
          day={day}
          stations={peak.pillars}
          settings={settings}
          dispatch={dispatch}
          minute={frame.busMinute}
          onChange={(s) => setChanged((all) => ({ ...all, [day.id]: s }))}
          onClose={() => setOpen(false)}
        />
      )}
      {showBoard && <NoticeBoard status={status} sources={day.sources} onClose={() => setOpen(false)} />}
      {!showPanel && !showBoard && (
        <button type="button" className="open-panel" onClick={openPanel}>{status ? "看公告" : "派车面板"}</button>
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
}

function Caption(props: CaptionProps) {
  const [title, first, second] = captionOf(props);
  return (
    <header>
      <h1>{title}</h1>
      <p>{first}{second && <><br />{second}</>}</p>
    </header>
  );
}

function captionOf({ frame, day, peak, dispatch: { plan }, settings, status }: CaptionProps): [ReactNode, ReactNode, ReactNode?] {
  const { story } = day;
  switch (frame.kind) {
    case "usual": {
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
          ? `这一小时有 ${people(Math.round(total / 100) * 100)} 人要过这一段，一列接驳列车只载 ${settings.trainCapacity} 人。`
          : `这${"零一两三四"[turnbacks]}个站只占进站人数的 ${percent(day.entryShare)}，却占接驳需求的 ${percent(peak.demandShare)}。`,
      ];
    }
    case "reroute":
      return [
        "有路可转，和没路可转",
        `绿色是改搭其他线的人。当天有路可转的行程少了 ${percent(-day.change.reroute)}，没路可转的少了 ${percent(-day.change.bridge)}。`,
        story.warnings[0],
      ];
    case "dispatch": {
      const now = settings.buses[0]!.count;
      const later = settings.buses.slice(1).reduce((n, b) => n + b.count, 0);
      const unknown = day.knownBuses === null && now === 0 && later === 0;
      return [
        <><time>{clockText(story.startMin + frame.busMinute)}</time>，{shortText(plan.busesShort)}</>,
        unknown ? "当天有没有巴士，公告里找不到。先看没有巴士会怎样。" : `${story.ifSent} ${now} 辆巴士${later > 0 ? `，再等晚到的 ${later} 辆` : ""}。`,
        "人柱现在只算还在等的人。",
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
    shuttle?.crosses && `接驳列车一列 ${s.trainCapacity} 人`,
    `往市中心的人占 ${percent(s.cityShare)}`,
    dispatching ? `巴士来回 ${s.busCycleMin} 分钟、一辆 ${s.busSeats} 人` : frame.kind === "setdown" && "掉头的列车照平常的班次",
    "每小时比例用 KTM 2025",
  ].filter(Boolean);
  return (
    <footer>
      <ul className="legend">
        <li><i className="dot riding" />一个光点 = {PEOPLE_PER_DOT} 人</li>
        {frame.kind === "reroute" && <li><i className="dot rerouted" />改搭其他线的人</li>}
        {frame.kind !== "notices" && <li><i className="dot waiting" />还在等车</li>}
        {!dispatching && shuttle?.crosses && <li><i className="dot carried" />接驳列车载走</li>}
        {dispatching && <li><i className="dot bus" />一个方块 = 1 辆巴士，淡色是空车</li>}
      </ul>
      <p>
        模拟，不是实时人数，人柱从 {clockText(story.startMin)} 算起。假设：{assumed.join("，")}。
        Putrajaya 线资料不齐，那里的人数偏少。
        {dispatching && shuttle?.crosses && "接驳列车后来的空位还没算进去，在等的人可能偏多。"}
        {day.missingLines.includes("SA") && "这一天没有 Shah Alam 线的资料，画成灰色。"}
      </p>
      <p>
        资料：data.gov.my（Rapid Rail 站到站、GTFS、KTM Komuter，CC BY 4.0），Rapid KL 公告。地图 © OpenStreetMap、OpenFreeMap。
        学生项目，跟 Rapid KL 和 Prasarana 没有关系。
      </p>
    </footer>
  );
}
