/** The 90-second story. Space plays and pauses, the arrow keys jump a chapter, Esc leaves. */
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { Network } from "../engine/network";
import type { Route } from "../scene/geometry";
import { PEOPLE_PER_DOT } from "../scene/pillars";
import { Scene } from "../scene/Scene";
import { REAL_TRIPS } from "../story/incident";
import { EXAM, HEARD, SAID, SAID_IN_ENGLISH, TALK, talkAt, type TalkDays, type TalkFrame, talkSettings } from "../story/talk";
import { clockText, durationOf } from "../story/timeline";
import { Figures } from "./Figures";
import { talkSafe } from "./safe";
import { type Theme, ThemeButton } from "./Theme";
import { Timeline } from "./Timeline";
import { usePlayer } from "./usePlayer";
import { people, span } from "./words";

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  days: TalkDays;
  theme: Theme;
  /** Opened with the button, so start as soon as it is ready */
  autoplay: boolean;
  onLeave: () => void;
}

/** The recorder uses this event to set the second and records frame by frame */
export const SEEK = "linebreak:seek";

export function Talk({ net, routes, days, theme, autoplay, onLeave }: Props) {
  const player = usePlayer(durationOf(TALK), 0);
  const { t, seek, play } = player;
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
    if (ready && autoplay) play();
  }, [ready, autoplay, play]);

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
      <Scene net={net} routes={routes} day={day} live={live} frame={frame} tone={theme.tone} safe={talkSafe} room={now.room} picking={null} onReady={() => setReady(true)} />
      <div className="shade" />
      {act === "ask" && <Heard since={now.since} left={TALK[index]!.end - TALK[index]!.start - now.since} />}
      <div className="story">{words(now)}</div>
      <p className="fine">
        {act === "real" ? "Data: official station-to-station counts, data.gov.my (CC BY 4.0)" : `Simulation, not live counts. 1 dot = ${PEOPLE_PER_DOT} people. Data: data.gov.my (CC BY 4.0), Rapid KL notices`}
        . Map © OpenStreetMap, OpenFreeMap. Student project, not affiliated with Rapid KL or Prasarana.
      </p>
      <div className="black" style={{ opacity: now.black }} />
      <div className="talk-controls">
        <Timeline player={player} chapters={TALK} index={index} />
        <ThemeButton {...theme} />
        <button type="button" onClick={onLeave}>Exit</button>
      </div>
    </main>
  );
}

const Line = ({ title, more }: { title: ReactNode; more?: ReactNode }) => (
  <>
    <h1>{title}</h1>
    {more && <p>{more}</p>}
  </>
);

/** The words of each part. Numbers are worked out first so playback stays smooth. */
function wordsOf({ A, B }: TalkDays, { said, six, enough }: ReturnType<typeof talkSettings>): (now: TalkFrame) => ReactNode {
  const aboard = people(Math.round([...A.usual.values()].reduce((a, b) => a + b, 0) / 1000) * 1000);
  const entries = Math.round(A.entryShare * 100);
  const plan = A.dispatch(said).plan;
  const toCity = A.dispatch({ ...said, cityShare: A.limits.cityShare[1] }).plan;
  const cityPercent = Math.round(A.limits.cityShare[1] * 100);
  const needB = B.dispatch(six).plan;
  const count = (s: typeof six) => s.buses[0]!.count;
  const hours = six.durationMin / 60;
  const lost = people(Math.round((REAL_TRIPS.usual - REAL_TRIPS.actual) / 100) * 100);
  const lostPercent = Math.round(100 * (1 - REAL_TRIPS.actual / REAL_TRIPS.usual));
  return ({ act, frame }) => {
    switch (act) {
      case "usual":
        return <Line title="An ordinary Thursday" more={`Just after 8 am, about ${aboard} people are on trains`} />;
      case "break":
        return <Line title="26 November: the track loses power" more="No through trains between Lembah Subang and Subang Jaya" />;
      case "setdown":
        return (
          <Line
            title={<><time><Figures>{clockText(A.story.startMin + Math.max(0, frame.minute))}</Figures></time>, whole trains emptied</>}
            more={`These two stations are ${entries}% of entries, but roughly 60% or more of the people who need a shuttle`}
          />
        );
      case "ask":
        return <Line title="Say one sentence. AI fills the form. A person confirms." />;
      case "buses":
        return (
          <Line
            title="Where to send buses, and how many are missing"
            more={`${count(said)} on hand, ${span(plan.busesNeeded)} needed at the peak. If ${cityPercent}% are heading downtown, ${span(toCity.busesNeeded)}`}
          />
        );
      case "six":
        return (
          <Line
            title={`8 December: only ${count(six)} buses announced`}
            more={`If the line stays cut, ${people(needB.backlogAtEnd)} people are still waiting after ${hours} hours`}
          />
        );
      case "more":
        return (
          <Line
            title={`The peak needs ${span(needB.busesNeeded)} buses`}
            more={`With ${count(enough)} from the start, every wave is cleared. So the first move is to call for help`}
          />
        );
      case "real":
        return (
          <>
            <p className="when">On 26 November</p>
            <h1>About {lost} fewer trips</h1>
            <p>Down about {lostPercent}% from usual. This is real gate data, for trips within the Kelana Jaya line only</p>
            <p className="last">Public data only. No new hardware.</p>
          </>
        );
    }
  };
}

/** The sentence appears first, then the form fills in row by row, and it is confirmed last */
function Heard({ since, left }: { since: number; left: number }) {
  const letters = Math.round(SAID.length * Math.min(1, since / 1.6));
  const rows: [string, string, string | null][] = [
    ["Buses now", `${HEARD.now}`, HEARD.now_quote],
    ["Bus round trip", `${HEARD.round_trip_min} min`, HEARD.round_trip_quote],
    ["Repair time", "Unknown", null],
  ];
  return (
    <div className="heard" style={{ opacity: Math.min(1, since / 0.4, Math.max(0, left - 0.8) / 0.4) }}>
      <p className="said">“{SAID.slice(0, letters)}”</p>
      <p className="gloss" style={{ opacity: since > 1.7 ? 1 : 0 }}>Malay and Chinese in one sentence: {SAID_IN_ENGLISH.toLowerCase()}</p>
      <dl>
        {rows.map(([name, value, quote], i) => (
          <div key={name} style={{ opacity: since > 2.2 + i * 0.5 ? 1 : 0 }}>
            <dt>{name}</dt>
            <dd>{value}{quote && <small>“{quote}”</small>}</dd>
          </div>
        ))}
      </dl>
      <p className="ok" style={{ opacity: since > 4.2 ? 1 : 0 }}>Calculated only after the controller confirms</p>
      <p className="exam" style={{ opacity: since > 5 ? 1 : 0 }}>On {EXAM.total} unseen sentences, AI got {EXAM.ai} right. Fixed rules got {EXAM.rules}.</p>
    </div>
  );
}
