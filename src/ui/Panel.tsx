import { type ReactNode, useId, useState } from "react";
import type { Pillar } from "../story/moment";
import { type Day, type Dispatch, REAL_TRIPS, type Settings } from "../story/incident";
import { clockText, stepAt, waitingAt } from "../story/timeline";
import { Figures } from "./Figures";
import { SpeechReader } from "./Reader";
import { buses as busCount, hours, people, percent, shortText, span } from "./words";

const MOST_BUSES = 200;

interface Props {
  day: Day;
  stations: readonly Pillar[];
  settings: Settings;
  dispatch: Dispatch;
  /** 开始派车后几分钟；还没讲到派巴士是 null */
  minute: number | null;
  /** 跳去看巴士怎么派 */
  onBuses: () => void;
  onChange: (s: Settings) => void;
  onClose: () => void;
  /** 放在最上面，例如选哪一段 */
  children?: ReactNode;
}

/** 自己点断时，接驳列车可以选几分钟一班：11 月 26 日是 12，5 月 12 日是 6 */
const TRAIN_CHOICES = [null, 12, 6];

export function Panel({ day, stations, settings: s, dispatch: { plan, rivals }, minute, onBuses, onChange, onClose, children }: Props) {
  const [tab, setTab] = useState<"plan" | "facts">("plan");
  const set = (change: Partial<Settings>) => onChange({ ...s, ...change });
  const setBatch = (i: number, change: Partial<Settings["buses"][number]>) =>
    set({ buses: s.buses.map((b, j) => (j === i ? { ...b, ...change } : b)) });
  const owned = s.buses.reduce((n, b) => n + b.count, 0);
  const { limits, defaults, story } = day;
  const clock = (after: number) => clockText(story.startMin + after);
  const assumedChanged = (["busCycleMin", "busSeats", "cityShare", "trainCapacity", "trainEveryMin"] as const).some((k) => s[k] !== defaults[k]);

  const sandbox = day.id === "X";
  const warnings = story.warnings.map((w) => <p key={w} className="warning">{w}</p>);
  if (stations.length === 0) {
    return (
      <aside className="panel" aria-label="Dispatch panel">
        <div className="answer">
          <h2>No buses needed</h2>
          <button type="button" className="close" onClick={onClose}>Close</button>
          <p>Everyone who would pass here can take another line, adding 15 minutes at most.</p>
          {warnings}
        </div>
        {children}
      </aside>
    );
  }

  return (
    <aside className="panel" aria-label="Dispatch panel">
      <div className="answer">
        <h2 aria-live="polite">{shortText(plan, day.trusted)}</h2>
        <button type="button" className="close" onClick={onClose}>Close</button>
        <p>
          {day.trusted ? "The peak needs" : "On the data we have, the peak needs"} {span(plan.busesNeeded)}, and you have {owned}.
          {day.trusted && plan.busesNeeded.max === 0 && " Shuttle trains can carry everyone."}
          {plan.busesNeeded.min !== plan.busesNeeded.max && " Low: buses full both ways. High: full one way only."}
        </p>
        {day.shuttle?.crosses && (
          <p className="with-train">{s.trainEveryMin === null ? "No shuttle train, buses only" : `Shuttle train every ${s.trainEveryMin} min, ${s.trainCapacity} people each`}</p>
        )}
        {warnings}
      </div>
      <div className="tabs" role="tablist">
        {([["plan", "Dispatch plan"], ["facts", "Assumptions & data"]] as const).map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{name}</button>
        ))}
      </div>
      {tab === "plan" ? (
      <>
      {children}
      <section>
        <h3>Buses on hand</h3>
        <SpeechReader settings={s} cycleLimit={limits.busCycleMin} onConfirm={onChange} />
        <div className="batch">
          <Count label="Buses now" value={s.buses[0]!.count} max={MOST_BUSES} onChange={(count) => setBatch(0, { count })} />
          ready to go now
        </div>
        {s.buses.slice(1).map((b, i) => (
          <div className="batch" key={i}>
            <Count label={`Later batch ${i + 1}: buses`} value={b.count} max={MOST_BUSES} onChange={(count) => setBatch(i + 1, { count })} />
            in
            <Count label={`Later batch ${i + 1}: minutes away`} value={b.arrivesAt} max={180} step={10} onChange={(arrivesAt) => setBatch(i + 1, { arrivesAt })} />
            min
            <button type="button" className="text" onClick={() => set({ buses: s.buses.filter((_, j) => j !== i + 1) })}>Remove</button>
          </div>
        ))}
        {s.buses.length < 4 && (
          <button type="button" className="text" onClick={() => set({ buses: [...s.buses, { count: 3, arrivesAt: 20 }] })}>
            Add a later batch
          </button>
        )}
        <p className="note">
          {sandbox ? (day.example ? `Example only: starts with ${day.example}, the calculated minimum. Change it to what you really have.` : "On the data we have no buses are needed, so this starts at 0.") : day.knownBuses === null ? `How many ran that day is unknown, so this starts at 0: ${day.busNote}.` : `That day: ${day.busNote}.`}
        </p>
        <fieldset className="choice">
          <legend>Repair time</legend>
          {[...new Set([60, 120, 180, s.durationMin])].sort((a, b) => a - b).map((min) => (
            <label key={min}>
              <input type="radio" name="duration" checked={s.durationMin === min} onChange={() => set({ durationMin: min })} />
              <span>{hours(min)}</span>
            </label>
          ))}
        </fieldset>
      </section>

      <Rivals rivals={rivals} end={clock(s.durationMin)} />

      {minute === null ? (
        <button type="button" className="cut wide" onClick={onBuses}>Watch the buses go out</button>
      ) : (
        <Sending plan={plan} stations={stations} settings={s} minute={minute} clock={clock} />
      )}
      <p className="note assumed">
        Assumes {s.busCycleMin} min round trips, {percent(s.cityShare)} heading downtown.
        <button type="button" className="text" onClick={() => setTab("facts")}>Change</button>
      </p>
      </>
      ) : (
      <>
      <section>
        <h3>Assumptions, not measurements</h3>
        <Slide label="Bus round trip" value={s.busCycleMin} limit={limits.busCycleMin} step={5} show={(x) => `${x} min`} note={day.cycleNote} onChange={(busCycleMin) => set({ busCycleMin })} />
        <Slide label="Heading downtown" value={s.cityShare} limit={limits.cityShare} step={0.05} show={percent} note="No data. Usually higher in the morning" onChange={(cityShare) => set({ cityShare })} />
        {sandbox && (
          <fieldset className="choice">
            <legend>Shuttle train</legend>
            {TRAIN_CHOICES.map((every) => (
              <label key={every}>
                <input type="radio" name="train" checked={s.trainEveryMin === every} onChange={() => set({ trainEveryMin: every })} />
                <span>{every === null ? "None" : `${every} min`}</span>
              </label>
            ))}
          </fieldset>
        )}
        {day.shuttle?.crosses && s.trainEveryMin !== null && <Slide label="People per shuttle train" value={s.trainCapacity} limit={limits.trainCapacity} step={8} show={(x) => x} note="Train type that day unknown" onChange={(trainCapacity) => set({ trainCapacity })} />}
        <fieldset className="choice">
          <legend>People per bus</legend>
          {limits.busSeats.map((seats, i) => (
            <label key={seats}>
              <input type="radio" name="seats" checked={s.busSeats === seats} onChange={() => set({ busSeats: seats })} />
              <span>{i ? "Double" : "Single"} {seats}</span>
            </label>
          ))}
        </fieldset>
        {assumedChanged && (
          <button
            type="button"
            className="text"
            onClick={() => onChange({ ...defaults, buses: s.buses, durationMin: s.durationMin })}
          >
            Reset assumptions
          </button>
        )}
      </section>

      <section>
        <h3>What really happened</h3>
        <Real day={day} />
      </section>
      </>
      )}
    </aside>
  );
}

/** 最多时有几人在等，画成长短。只写真实算出来的人数，不写谁赢几成：我们的方法不是每次都最好。 */
function Rivals({ rivals, end }: { rivals: Dispatch["rivals"]; end: string }) {
  const longest = Math.max(1, ...rivals.map((r) => r.most));
  const same = rivals.every((r) => Math.abs(r.most - rivals[0]!.most) < 1 && Math.abs(r.atEnd - rivals[0]!.atEnd) < 1);
  return (
    <section>
      <h3>Most people waiting, by method</h3>
      <ul className="rivals">
        {rivals.map((r, i) => (
          <li key={r.name} className={i === 0 ? "ours" : undefined}>
            <span>{r.name}</span>
            <strong><Figures>{people(r.most)}</Figures></strong>
            <i style={{ width: `${(100 * r.most) / longest}%` }} />
            <small>{people(r.atEnd)} left at {end}</small>
          </li>
        ))}
      </ul>
      <p className="note">{longest === 1 ? "Nobody has to wait." : same ? "With this many buses, all three methods give the same result." : "Shorter is better. The other two are only for comparison. We do not claim controllers work this way."}</p>
    </section>
  );
}

interface SendingProps {
  plan: Dispatch["plan"];
  stations: readonly Pillar[];
  settings: Settings;
  minute: number;
  clock: (after: number) => string;
}

/** 这十分钟，每个站派几辆 */
function Sending({ plan, stations, settings: s, minute, clock }: SendingProps) {
  const step = stepAt(plan, minute);
  const next = plan.steps[plan.steps.indexOf(step) + 1]?.at ?? s.durationMin;
  const here = s.buses.reduce((n, b) => n + (b.arrivesAt <= step.at ? b.count : 0), 0);
  const spare = here - [...step.buses.values()].reduce((a, b) => a + b, 0);
  return (
    <section>
      <h3>Where buses go, {clock(step.at)} to {clock(next)}</h3>
      <table>
        <thead><tr><th>Station</th><th>Buses</th><th>Waiting</th></tr></thead>
        <tbody>
          {stations.map((p) => (
            <tr key={p.gate}>
              <th scope="row">{p.name}</th>
              <td>{step.buses.get(p.gate)}</td>
              <td><Figures>{people(waitingAt(plan, p.gate, minute))}</Figures></td>
            </tr>
          ))}
        </tbody>
      </table>
      {spare > 0 && <p className="note">{busCount(spare)} kept in reserve. Everyone can be carried without {spare === 1 ? "it" : "them"}.</p>}
    </section>
  );
}

/** 闸机真的录到的变化，不是派车方案的效果 */
function Real({ day: { id, change } }: { day: Day }) {
  if (id === "A") {
    return (
      <>
        <p>
          About {people(Math.round((REAL_TRIPS.usual - REAL_TRIPS.actual) / 100) * 100)} fewer trips, down about {percent(1 - REAL_TRIPS.actual / REAL_TRIPS.usual)}.
        </p>
        <p className="note">
          Usually about {people(REAL_TRIPS.usual)} trips use this section. That day it was {people(REAL_TRIPS.actual)}, counting trips within the Kelana Jaya line only. This is not an effect of the dispatch plan.
        </p>
      </>
    );
  }
  if (!change) return <p className="note">This is a made-up cut using an ordinary weekday, so there are no real figures to compare.</p>;
  return (
    <>
      <p>Trips with no other route fell {percent(-change.bridge)}. Trips that could switch fell {percent(-change.reroute)}.</p>
      <p className="note">Full-day gate counts against ordinary days, on the affected lines only. This is not an effect of the dispatch plan.</p>
    </>
  );
}

function Count({ label, value, max, step = 1, onChange }: { label: string; value: number; max: number; step?: number; onChange: (n: number) => void }) {
  const change = (n: number) => {
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(0, Math.round(n))));
  };
  return (
    <span className="count">
      <button type="button" aria-label={`${label}: fewer`} disabled={value <= 0} onClick={() => change(value - step)}>−</button>
      <input type="number" inputMode="numeric" aria-label={label} min={0} max={max} value={value} onChange={(e) => change(e.currentTarget.valueAsNumber)} />
      <button type="button" aria-label={`${label}: more`} disabled={value >= max} onClick={() => change(value + step)}>+</button>
    </span>
  );
}

interface SlideProps {
  label: string;
  value: number;
  limit: readonly [number, number];
  step: number;
  show: (x: number) => ReactNode;
  note: string;
  onChange: (x: number) => void;
}

function Slide({ label, value, limit: [min, max], step, show, note, onChange }: SlideProps) {
  const id = useId();
  return (
    <div className="slide">
      <label htmlFor={id}>
        {label} <span className="note">{note}</span>
      </label>
      <output htmlFor={id}>{show(value)}</output>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.currentTarget.valueAsNumber.toFixed(2)))} />
    </div>
  );
}
