import { type ReactNode, useId, useMemo, useState } from "react";
import type { Pillar } from "../story/moment";
import { type Day, type Dispatch, REAL_TRIPS, type Rival, type Settings } from "../story/incident";
import { clockText, stepAt, wholeWaiting } from "../story/timeline";
import { Figures } from "./Figures";
import { SpeechReader } from "./Reader";
import { buses as busCount, duration, hours, people, percent, shortText, span } from "./words";

const MOST_BUSES = 200;

interface Props {
  day: Day;
  stations: readonly Pillar[];
  settings: Settings;
  dispatch: Dispatch;
  /** Minutes since the buses started. null before that chapter */
  minute: number | null;
  /** Jump to where the buses go */
  onBuses: () => void;
  onChange: (s: Settings) => void;
  onClose: () => void;
  /** Goes at the top, for example the segment picker */
  children?: ReactNode;
}

/** For your own cut, choices of minutes between shuttle trains: 12 on 26 November, 6 on 12 May */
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
        <h2 aria-live="polite" className={`verdict${!day.trusted ? " unsure" : plan.busesShort.max > 0 ? " short" : ""}`}>
          {shortText(plan, day.trusted).split(/(\d+(?: to \d+)?)/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}
        </h2>
        <button type="button" className="close" onClick={onClose}>Close</button>
        <p>
          {day.trusted && plan.busesNeeded.max === 0 ? "Shuttle trains can carry everyone" : `${day.trusted ? "Peak needs" : "On this data, peak needs"} ${span(plan.busesNeeded)} buses`} · {owned} on hand
        </p>
        {day.shuttle?.crosses && (
          <p className="with-train">
            {/* Real disruptions follow the notices. For your own cut the shuttle train is only our assumption */}
            {sandbox && s.trainEveryMin !== null && <span className="assume">Assumed</span>}
            {s.trainEveryMin === null ? "No shuttle train, buses only" : `Shuttle train every ${s.trainEveryMin} min${sandbox ? "" : `, ${s.trainCapacity} people each`}`}
            {sandbox && <button type="button" className="text" onClick={() => set({ trainEveryMin: s.trainEveryMin === null ? defaults.trainEveryMin : null })}>{s.trainEveryMin === null ? "Add one" : "Turn off"}</button>}
          </p>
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
      <section className="card fleet">
        <h3>Buses on hand</h3>
        <SpeechReader settings={s} cycleLimit={limits.busCycleMin} onConfirm={onChange} />
        <div className="batch">
          <Count label="Buses now" value={s.buses[0]!.count} max={MOST_BUSES} onChange={(count) => setBatch(0, { count })} />
          ready now
          {s.buses.length < 4 && (
            <button type="button" className="text" onClick={() => set({ buses: [...s.buses, { count: 3, arrivesAt: 20 }] })}>Add a later batch</button>
          )}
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
        {/* Only true until someone changes the buses */}
        {JSON.stringify(s.buses) === JSON.stringify(defaults.buses) && !(sandbox && assumedChanged) && <p className="note">
          {sandbox ? (day.example ? `Example: starts with ${day.example}, the calculated minimum` : "Starts at 0: none needed on this data") : day.knownBuses === null ? "Unknown how many ran, so this starts at 0" : `Starts with the ${day.knownBuses} in that day's notices`}
        </p>}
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

      <Waiting rivals={rivals} day={day} settings={s} end={clock(s.durationMin)} />

      {minute === null ? (
        <button type="button" className="cut wide" onClick={onBuses}>Watch the buses go out</button>
      ) : (
        <Sending plan={plan} stations={stations} settings={s} minute={minute} clock={clock} />
      )}
      <p className="note assumed">
        Assumes {s.busCycleMin} min round trip, {percent(s.cityShare)} downtown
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
            <legend>Shuttle train (assumed)</legend>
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
        <h3>How to read the plan</h3>
        <p className="note">
          Buses needed is a range. Low: buses run full both ways. High: full one way only.
          {" "}People waiting is simulated. With more buses means sent at the start. A station counts as cleared once nobody waits there. This is only counted up to the repair, because trains run again after it. The other two methods are only for comparison, and are left out when they give the same result. We do not claim controllers work that way, or that ours always wins. Ours carries as many people as it can, and shares the wait between stations.
          {sandbox ? " The number of buses is an example. Change it to what you really have." : ` Buses that day: ${day.busNote}.`}
        </p>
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

/** How many more buses to try */
const MORE = [10, 20, 30];

/**
 * The most people waiting, drawn as bars, now and with more buses. This is always shown: how much help to ask for matters most.
 * How else the same buses could be sent only matters when it makes a difference, so it folds out below.
 */
function Waiting({ rivals, day, settings, end }: { rivals: Dispatch["rivals"]; day: Day; settings: Settings; end: string }) {
  const [ours, ...others] = rivals as [Rival, ...Rival[]];
  const owned = settings.buses.reduce((n, b) => n + b.count, 0);
  const more = useMemo(() => MORE.map((extra) => ({ name: `${extra} more`, ...day.withMore(settings, extra) })), [day, settings]);
  if (ours.most < 1) {
    return (
      <section className="card">
        <h3>People waiting</h3>
        <p className="note">Nobody has to wait</p>
      </section>
    );
  }
  // Only up to the repair: after that trains run again, so nobody waits for buses any more
  const cleared = (r: Rival) => (r.slowest <= settings.durationMin ? duration(r.slowest) : null);
  // Within 1 person is only rounding
  const same = others.every((r) => Math.abs(r.most - ours.most) <= 1 && Math.abs(r.atEnd - ours.atEnd) <= 1 && cleared(r) === cleared(ours));
  return (
    <section className="card">
      <Bars title="Waiting (simulated)" end={end} rows={[{ ...ours, name: `${busCount(owned)} on hand` }, ...more]} />
      {/* The same number of people can wait while one station is left behind, so say how long the slowest one takes */}
      <p className="note slowest">
        {cleared(ours) ? <>Slowest station cleared after <strong>{cleared(ours)}</strong></> : <><strong>Not all cleared</strong> before the repair at {end}</>}
      </p>
      {same ? <p className="note slowest">The same with all three ways to send them</p> : (
        <details>
          <summary>Compare other ways to send them</summary>
          <Bars title="Same buses" end={end} rows={rivals} against={others[0]!} />
          <p className="note slowest">{rivals.some(cleared) ? `Slowest station: ${rivals.map((r, i) => `${["ours", "entries", "even split"][i]} ${cleared(r) ?? "not in time"}`).join(", ")}` : "None of the three clears every station in time"}</p>
        </details>
      )}
    </section>
  );
}

/** against: adds a percentage for the peak only, with the current settings. It is shown even when ours is worse */
function Bars({ title, end, rows, against }: { title: string; end: string; rows: readonly Omit<Rival, "slowest">[]; against?: Rival }) {
  const longest = Math.max(1, ...rows.map((r) => r.most));
  const change = against && against.most >= 1 ? Math.round(100 * (rows[0]!.most / against.most - 1)) : 0;
  return (
    <table className="rivals">
      <thead><tr><th><h3>{title}</h3></th><th>Peak</th><th>At {end}</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.name} className={i === 0 ? "ours" : undefined}>
            <th scope="row">
              {r.name}
              {i === 0 && change !== 0 && <span className={change < 0 ? "tag" : "tag worse"}>{change < 0 ? "−" : "+"}{Math.abs(change)}% vs entries</span>}
              <i style={{ width: `${(100 * r.most) / longest}%` }} />
            </th>
            <td><Figures>{people(r.most)}</Figures></td>
            <td className="left"><Figures>{people(r.atEnd)}</Figures></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface SendingProps {
  plan: Dispatch["plan"];
  stations: readonly Pillar[];
  settings: Settings;
  minute: number;
  clock: (after: number) => string;
}

/** Buses sent to each station in these ten minutes */
function Sending({ plan, stations, settings: s, minute, clock }: SendingProps) {
  const step = stepAt(plan, minute);
  const next = plan.steps[plan.steps.indexOf(step) + 1]?.at ?? s.durationMin;
  const here = s.buses.reduce((n, b) => n + (b.arrivesAt <= step.at ? b.count : 0), 0);
  const waiting = wholeWaiting(plan, minute);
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
              <td><Figures>{people(waiting.get(p.gate)!)}</Figures></td>
            </tr>
          ))}
        </tbody>
      </table>
      {spare > 0 && <p className="note">{busCount(spare)} not used now, nobody needs {spare === 1 ? "it" : "them"}</p>}
    </section>
  );
}

/** Changes actually recorded by the gates, not an effect of the plan */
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
      <input type="number" inputMode="numeric" aria-label={label} min={0} max={max} value={value} onFocus={(e) => e.currentTarget.select()} onChange={(e) => {
        const typed = e.currentTarget.valueAsNumber;
        change(typed);
        if (Number.isFinite(typed)) e.currentTarget.value = String(typed); // Typing 6 after 0 should not give 06
      }} />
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
