/** 90 秒故事的画面。空白键开始和暂停，左右键跳一段，Esc 离开。 */
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { Network } from "../engine/network";
import type { Route } from "../scene/geometry";
import { PEOPLE_PER_DOT } from "../scene/pillars";
import { Scene } from "../scene/Scene";
import { REAL_TRIPS } from "../story/incident";
import { EXAM, HEARD, SAID, TALK, talkAt, type TalkDays, type TalkFrame, talkSettings } from "../story/talk";
import { clockText, durationOf } from "../story/timeline";
import { talkSafe } from "./safe";
import { Timeline } from "./Timeline";
import { usePlayer } from "./usePlayer";
import { people, span } from "./words";

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  days: TalkDays;
  onLeave: () => void;
}

/** 录像程序用这个事件指定第几秒，一格一格录 */
export const SEEK = "linebreak:seek";

export function Talk({ net, routes, days, onLeave }: Props) {
  const player = usePlayer(durationOf(TALK), 0);
  const { t, seek } = player;
  const [recording, setRecording] = useState(false);
  const [ready, setReady] = useState(false);
  const settings = useMemo(() => talkSettings(days), [days]);
  const now = useMemo(() => talkAt(t, days, settings), [t, days, settings]);
  const { day, settings: used, frame, act, index } = now;
  const plan = useMemo(() => day.dispatch(used).plan, [day, used]);
  const live = useMemo(
    () => ({ peak: day.peak(used), plan, busCycleMin: used.busCycleMin, trainEveryMin: used.trainEveryMin, status: null, preview: null }),
    [day, used, plan],
  );
  const words = useMemo(() => wordsOf(days, settings), [days, settings]);

  useEffect(() => {
    const onSeek = (e: Event) => {
      setRecording(true);
      seek((e as CustomEvent<number>).detail);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") onLeave();
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.code];
      if (!step || e.target instanceof HTMLInputElement) return;
      seek(TALK[Math.min(TALK.length - 1, Math.max(0, index + step))]!.start);
    };
    window.addEventListener(SEEK, onSeek);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(SEEK, onSeek);
      window.removeEventListener("keydown", onKey);
    };
  }, [seek, onLeave, index]);

  return (
    <main className={`talk act-${act}`} data-ready={ready || undefined} data-recording={recording || undefined}>
      <Scene net={net} routes={routes} day={day} live={live} frame={frame} safe={talkSafe} room={now.room} picking={null} onReady={() => setReady(true)} />
      <div className="shade" />
      {act === "ask" && <Heard since={now.since} left={TALK[index]!.end - TALK[index]!.start - now.since} />}
      <div className="story">{words(now)}</div>
      <p className="fine">
        {act === "real" ? "资料：data.gov.my 官方站到站资料（CC BY 4.0）" : `模拟，不是实时人数。一个光点 = ${PEOPLE_PER_DOT} 人。资料：data.gov.my（CC BY 4.0）、Rapid KL 公告`}
        。地图 © OpenStreetMap、OpenFreeMap。学生项目，跟 Rapid KL 和 Prasarana 没有关系。
        <span lang="en"> {act !== "real" && "Simulation, not live data. "}Student project, not affiliated with Rapid KL or Prasarana.</span>
      </p>
      <div className="black" style={{ opacity: now.black }} />
      <div className="talk-controls">
        <Timeline player={player} chapters={TALK} index={index} />
        <button type="button" onClick={onLeave}>离开</button>
      </div>
    </main>
  );
}

const Line = ({ zh, en, more, moreEn }: { zh: ReactNode; en: ReactNode; more?: ReactNode; moreEn?: ReactNode }) => (
  <>
    <h1>{zh}</h1>
    <p className="en" lang="en">{en}</p>
    {more && <p className="more">{more}</p>}
    {moreEn && <p className="en" lang="en">{moreEn}</p>}
  </>
);

/** 每一段的字。数字先算好，播放时才不会卡。 */
function wordsOf({ A, B }: TalkDays, { said, six, enough }: ReturnType<typeof talkSettings>): (now: TalkFrame) => ReactNode {
  const aboard = people(Math.round([...A.usual.values()].reduce((a, b) => a + b, 0) / 1000) * 1000);
  const entries = Math.round(A.entryShare * 100);
  const plan = A.dispatch(said).plan;
  const toCity = A.dispatch({ ...said, cityShare: A.limits.cityShare[1] }).plan;
  const cityPercent = Math.round(A.limits.cityShare[1] * 100);
  const needB = B.dispatch(six).plan;
  const buses = (s: typeof six) => s.buses[0]!.count;
  const hours = six.durationMin / 60;
  const lost = people(Math.round((REAL_TRIPS.usual - REAL_TRIPS.actual) / 100) * 100);
  const lostPercent = Math.round(100 * (1 - REAL_TRIPS.actual / REAL_TRIPS.usual));
  const en = (r: { min: number; max: number }) => `${r.min} to ${r.max}`;
  return ({ act, frame }) => {
    const clock = (day: typeof A, minute: number) => <time>{clockText(day.story.startMin + Math.max(0, minute))}</time>;
    switch (act) {
      case "usual":
        return <Line zh="平常的星期四" en="An ordinary Thursday" more={`早上 8 点多，大约 ${aboard} 人在车上`} moreEn={`Just after 8 am, about ${aboard} people are on trains`} />;
      case "break":
        return <Line zh="11 月 26 日，轨道断电" en="26 November: the track loses power" more="Lembah Subang 至 Subang Jaya，列车过不去" moreEn="No through trains between Lembah Subang and Subang Jaya" />;
      case "setdown":
        return (
          <Line
            zh={<>{clock(A, frame.minute)}，整车人被放下来</>}
            en="Trains turn back and empty out"
            more={`这两个站只占进站人数的 ${entries}%，却占接驳需求的约六成或以上`}
            moreEn={`These two stations are ${entries}% of entries, but roughly 60% or more of the people who need a shuttle`}
          />
        );
      case "ask":
        return <Line zh="说一句话，AI 填表，人来确认" en="Say one sentence. AI fills the form. A person confirms." />;
      case "buses":
        return (
          <Line
            zh="派去哪里，还差几辆"
            en="Where to send them, and how many are missing"
            more={`手上 ${buses(said)} 辆，最忙时需要 ${span(plan.busesNeeded)} 辆。如果 ${cityPercent}% 的人往市中心，要 ${span(toCity.busesNeeded)} 辆`}
            moreEn={`${buses(said)} on hand, ${en(plan.busesNeeded)} needed at the peak, or ${en(toCity.busesNeeded)} if ${cityPercent}% are heading downtown`}
          />
        );
      case "six":
        return (
          <Line
            zh={<>12 月 8 日，公告里只有 {buses(six)} 辆</>}
            en={`8 December: only ${buses(six)} buses announced`}
            more={`如果一直断着，${hours} 小时后还有 ${people(needB.backlogAtEnd)} 人在等`}
            moreEn={`If the line stays cut, ${people(needB.backlogAtEnd)} people are still waiting after ${hours} hours`}
          />
        );
      case "more":
        return (
          <Line
            zh={`最忙时需要 ${span(needB.busesNeeded)} 辆`}
            en={`${en(needB.busesNeeded)} buses needed at the peak`}
            more={`假如一开始就有 ${buses(enough)} 辆，每一批人都载得完。所以第一时间就该求增援`}
            moreEn={`With ${buses(enough)} from the start, every wave is cleared. So call for help first`}
          />
        );
      case "real":
        return (
          <>
            <p className="when">11 月 26 日那天 <span lang="en">On 26 November</span></p>
            <h1>少了约 {lost} 趟行程</h1>
            <p className="en" lang="en">About {lost} fewer trips than usual</p>
            <p className="more">比平常少约 {lostPercent}%。这是真实的闸机资料，只算 Kelana Jaya 线内</p>
            <p className="en" lang="en">Down about {lostPercent}%. This is real gate data, trips within the Kelana Jaya line only</p>
            <p className="more last">只用公开资料，不用新硬件</p>
            <p className="en" lang="en">Public data only. No new hardware.</p>
          </>
        );
    }
  };
}

/** 话先出现，表格再一格一格填，最后才确认 */
function Heard({ since, left }: { since: number; left: number }) {
  const letters = Math.round(SAID.length * Math.min(1, since / 1.6));
  const rows: [string, string, string, string | null][] = [
    ["现在几辆", "Ready now", `${HEARD.now} 辆`, HEARD.now_quote],
    ["巴士来回一趟", "Round trip", `${HEARD.round_trip_min} 分钟`, HEARD.round_trip_quote],
    ["还要修多久", "Repair time", "不知道 unknown", null],
  ];
  return (
    <div className="heard" style={{ opacity: Math.min(1, since / 0.4, Math.max(0, left - 0.8) / 0.4) }}>
      <p className="said">“{SAID.slice(0, letters)}”</p>
      <dl>
        {rows.map(([zh, en, value, quote], i) => (
          <div key={zh} style={{ opacity: since > 2.2 + i * 0.5 ? 1 : 0 }}>
            <dt>{zh} <span lang="en">{en}</span></dt>
            <dd>{value}{quote && <small>“{quote}”</small>}</dd>
          </div>
        ))}
      </dl>
      <p className="ok" style={{ opacity: since > 4.2 ? 1 : 0 }}>调度员确认后才计算 <span lang="en">Calculated only after the controller confirms</span></p>
      <p className="exam" style={{ opacity: since > 5 ? 1 : 0 }}>
        {EXAM.total} 句没看过的话：AI 对 {EXAM.ai} 句，规则对 {EXAM.rules} 句
        <span lang="en">{EXAM.total} unseen sentences: AI {EXAM.ai} right, rules {EXAM.rules}</span>
      </p>
    </div>
  );
}
