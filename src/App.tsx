import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readBundled } from "./data/bundled";
import { loadBase } from "./data/load";
import type { Network } from "./engine/network";
import { parseRoutes, type Route } from "./scene/geometry";
import { PEOPLE_PER_DOT } from "./scene/pillars";
import { Scene } from "./scene/Scene";
import { type Moment, nov26Peak } from "./story/nov26";
import { clockText, DURATION, type Frame, frameAt } from "./story/timeline";
import { Timeline } from "./ui/Timeline";
import { usePlayer } from "./ui/usePlayer";

interface Loaded {
  net: Network;
  routes: Map<string, Route>;
  moment: Moment;
}

async function load(): Promise<Loaded> {
  const base = await loadBase(readBundled);
  const [routes, moment] = await Promise.all([readBundled("lines.geojson").then(parseRoutes), nov26Peak(base, readBundled)]);
  return { net: base.net, routes, moment };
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

function Replay({ net, routes, moment }: Loaded) {
  // 用户要求减少动画时，不自动播放，直接给看最后的画面
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const player = usePlayer(DURATION, still ? DURATION : 0);
  const { t, play } = player;
  const frame = useMemo(() => frameAt(t), [t]);
  const [ready, setReady] = useState(false);
  const started = useRef(false);
  const onReady = useCallback(() => {
    setReady(true);
    if (started.current) return;
    started.current = true;
    if (!still) play();
  }, [still, play]);

  return (
    <main data-ready={ready || undefined}>
      <Scene net={net} routes={routes} moment={moment} frame={frame} onReady={onReady} />
      <div className="words">
        <Caption frame={frame} moment={moment} />
        <Timeline player={player} chapter={frame.chapter} />
        <Notes moment={moment} />
      </div>
    </main>
  );
}

const percent = (x: number) => `${Math.round(x * 100)}%`;

function Caption({ frame, moment: m }: { frame: Frame; moment: Moment }) {
  const aboard = useMemo(() => Math.round([...m.usual.values()].reduce((a, b) => a + b, 0) / 1000) * 1000, [m]);
  const words: [ReactNode, ReactNode][] = [
    ["平常的星期四", <>早上 8 点多，大约 {aboard.toLocaleString("en-US")} 人在车上。</>],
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
        这两个站只占进站人数的 {percent(m.entryShare)}，却占接驳需求的 {percent(m.demandShare)}。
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

function Notes({ moment: m }: { moment: Moment }) {
  return (
    <footer>
      <ul className="legend">
        <li><i className="dot riding" />一个光点 = {PEOPLE_PER_DOT} 人</li>
        <li><i className="dot waiting" />还在等车</li>
        <li><i className="dot carried" />接驳列车载走</li>
      </ul>
      <p>
        模拟，不是实时人数，人柱从 8 点算起。假设：接驳列车一列 {m.trainCapacity} 人，往市中心和往外的人
        {m.cityShare === 0.5 ? "各一半" : `是 ${percent(m.cityShare)} 和 ${percent(1 - m.cityShare)}`}，掉头的列车照平常 {m.headwayMin} 分钟一班，每小时比例用 KTM 2025。Putrajaya 线资料不齐，那里的人数偏少。
      </p>
      <p>
        资料：data.gov.my（Rapid Rail 站到站、GTFS、KTM Komuter，CC BY 4.0），Rapid KL 公告。地图 © OpenStreetMap、OpenFreeMap。
        学生项目，跟 Rapid KL 和 Prasarana 没有关系。
      </p>
    </footer>
  );
}
