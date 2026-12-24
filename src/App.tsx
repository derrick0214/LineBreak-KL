import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readBundled } from "./data/bundled";
import { loadBase } from "./data/load";
import type { Network } from "./engine/network";
import { parseRoutes, type Route } from "./scene/geometry";
import { PEOPLE_PER_DOT } from "./scene/pillars";
import { Scene } from "./scene/Scene";
import { type Dispatch, loadNov26, type Nov26, type Peak, type Settings } from "./story/nov26";
import { CHAPTERS, clockText, DISPATCH, DURATION, type Frame, frameAt } from "./story/timeline";
import { Panel } from "./ui/Panel";
import { Timeline } from "./ui/Timeline";
import { usePlayer } from "./ui/usePlayer";
import { people, percent, shortText } from "./ui/words";

interface Loaded {
  net: Network;
  routes: Map<string, Route>;
  day: Nov26;
}

async function load(): Promise<Loaded> {
  const base = await loadBase(readBundled);
  const [routes, day] = await Promise.all([readBundled("lines.geojson").then(parseRoutes), loadNov26(base, readBundled)]);
  return { net: base.net, routes, day };
}

export function App() {
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    load().then(setData, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) return <p className="failed">资料读不到：{error}。请重新打开网页。</p>;
  return data ? <Replay {...data} /> : null;
}

/** 屏幕窄时，面板会盖住画面，所以先收起来 */
const roomForPanel = () => window.innerWidth >= 900;

function Replay({ net, routes, day }: Loaded) {
  // 用户要求减少动画时，不自动播放，直接给看人柱最高的画面
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const player = usePlayer(DURATION, still ? CHAPTERS[DISPATCH]!.start - 0.1 : 0);
  const { t, play, seek } = player;
  const [settings, setSettings] = useState(day.defaults);
  const [open, setOpen] = useState(roomForPanel);
  const frame = useMemo(() => frameAt(t, settings.durationMin), [t, settings.durationMin]);
  const peak = useMemo(() => day.peak(settings), [day, settings]);
  const dispatch = useMemo(() => day.dispatch(settings), [day, settings]);
  const live = useMemo(() => ({ peak, plan: dispatch.plan, busCycleMin: settings.busCycleMin }), [peak, dispatch, settings.busCycleMin]);

  const [ready, setReady] = useState(false);
  const started = useRef(false);
  const onReady = useCallback(() => {
    setReady(true);
    if (started.current) return;
    started.current = true;
    if (!still) play();
  }, [still, play]);

  const dispatching = frame.chapter === DISPATCH;
  const showPanel = dispatching && open;
  const openPanel = () => {
    setOpen(true);
    if (dispatching) return;
    if (still) seek(DURATION);
    else {
      seek(CHAPTERS[DISPATCH]!.start);
      play();
    }
  };

  return (
    <main data-ready={ready || undefined} className={showPanel ? "with-panel" : undefined}>
      <Scene net={net} routes={routes} day={day} live={live} frame={frame} panel={showPanel} onReady={onReady} />
      <div className="words">
        <Caption frame={frame} day={day} peak={peak} dispatch={dispatch} settings={settings} />
        <Timeline player={player} chapter={frame.chapter} />
        <Notes day={day} settings={settings} dispatching={frame.dispatch > 0} />
      </div>
      {showPanel ? (
        <Panel
          day={day}
          stations={peak.pillars}
          settings={settings}
          dispatch={dispatch}
          minute={frame.busMinute}
          onChange={setSettings}
          onClose={() => setOpen(false)}
        />
      ) : (
        <button type="button" className="open-panel" onClick={openPanel}>派车面板</button>
      )}
    </main>
  );
}

interface CaptionProps {
  frame: Frame;
  day: Nov26;
  peak: Peak;
  dispatch: Dispatch;
  settings: Settings;
}

function Caption({ frame, day, peak, dispatch: { plan }, settings }: CaptionProps) {
  const aboard = useMemo(() => Math.round([...day.usual.values()].reduce((a, b) => a + b, 0) / 1000) * 1000, [day]);
  const now = settings.buses[0]!.count;
  const later = settings.buses.slice(1).reduce((n, b) => n + b.count, 0);
  const words: [ReactNode, ReactNode][] = [
    ["平常的星期四", <>早上 8 点多，大约 {people(aboard)} 人在车上。</>],
    [
      "11 月 26 日，轨道断电",
      <>
        Lembah Subang 至 Subang Jaya，正常列车过不去。
        <br />
        几时开始没有官方说法，早上 6:33 已经有乘客发帖。
      </>,
    ],
    [
      <><time>{clockText(frame.minute)}</time>，整车人被放下来</>,
      <>
        列车在断口两端掉头，车上的人全部要下车。
        <br />
        这两个站只占进站人数的 {percent(day.entryShare)}，却占接驳需求的 {percent(peak.demandShare)}。
      </>,
    ],
    [
      <><time>{clockText(frame.busMinute)}</time>，{shortText(plan.busesShort)}</>,
      <>
        如果 8 点就派出手上的 {now} 辆巴士{later > 0 && `，再等晚到的 ${later} 辆`}。
        <br />
        人柱现在只算还在等的人。
      </>,
    ],
  ];
  const [title, body] = words[frame.chapter]!;
  return (
    <header>
      <h1>{title}</h1>
      <p>{body}</p>
    </header>
  );
}

function Notes({ day, settings: s, dispatching }: { day: Nov26; settings: Settings; dispatching: boolean }) {
  return (
    <footer>
      <ul className="legend">
        <li><i className="dot riding" />一个光点 = {PEOPLE_PER_DOT} 人</li>
        <li><i className="dot waiting" />还在等车</li>
        {dispatching ? (
          <li><i className="dot bus" />一个方块 = 1 辆巴士，淡色是空车</li>
        ) : (
          <li><i className="dot carried" />接驳列车载走</li>
        )}
      </ul>
      <p>
        模拟，不是实时人数，人柱从 8 点算起。假设：接驳列车一列 {s.trainCapacity} 人，往市中心的人占 {percent(s.cityShare)}，
        {dispatching ? `巴士来回 ${s.busCycleMin} 分钟、一辆 ${s.busSeats} 人` : `掉头的列车照平常 ${day.headwayMin} 分钟一班`}，每小时比例用 KTM 2025。Putrajaya 线资料不齐，那里的人数偏少。
      </p>
      <p>
        资料：data.gov.my（Rapid Rail 站到站、GTFS、KTM Komuter，CC BY 4.0），Rapid KL 公告。地图 © OpenStreetMap、OpenFreeMap。
        学生项目，跟 Rapid KL 和 Prasarana 没有关系。
      </p>
    </footer>
  );
}
