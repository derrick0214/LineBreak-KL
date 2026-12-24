import { useEffect, useState } from "react";
import { readBundled } from "./data/bundled";
import { loadBase } from "./data/load";
import type { Network } from "./engine/network";
import { parseRoutes, type Route } from "./scene/geometry";
import { PEOPLE_PER_DOT } from "./scene/layers";
import { Scene } from "./scene/Scene";
import { type Moment, nov26Peak } from "./story/nov26";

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

const percent = (x: number) => `${Math.round(x * 100)}%`;

export function App() {
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    load().then(setData, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) return <p className="failed">资料读不到：{error}。请重新打开网页。</p>;
  if (!data) return null;
  const { moment: m } = data;
  return (
    <main>
      <Scene {...data} />
      <header>
        <h1>11 月 26 日，轨道断电</h1>
        <p>
          早上 8 点至 9 点，列车在两端掉头，把整车人放下来。
          <br />
          这两个站只占进站人数的 {percent(m.entryShare)}，却占接驳需求的 {percent(m.demandShare)}。
        </p>
      </header>
      <footer>
        <ul className="legend">
          <li><i className="dot riding" />一个光点 = {PEOPLE_PER_DOT} 人</li>
          <li><i className="dot carried" />接驳列车载走</li>
          <li><i className="dot waiting" />载不走，等巴士</li>
        </ul>
        <p>
          模拟，不是实时人数。假设：接驳列车一列 {m.trainCapacity} 人，往市中心和往外的人
          {m.cityShare === 0.5 ? "各一半" : `是 ${percent(m.cityShare)} 和 ${percent(1 - m.cityShare)}`}，每小时比例用 KTM 2025。
        </p>
        <p>
          资料：data.gov.my（Rapid Rail 站到站、GTFS、KTM Komuter，CC BY 4.0），Rapid KL 公告。地图 © OpenStreetMap、OpenFreeMap。
          学生项目，跟 Rapid KL 和 Prasarana 没有关系。
        </p>
      </footer>
    </main>
  );
}
