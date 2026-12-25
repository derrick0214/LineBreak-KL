import { type ReactNode, useId, useState } from "react";
import type { Pillar } from "../story/moment";
import { type Day, type Dispatch, REAL_TRIPS, type Settings } from "../story/incident";
import { clockText, stepAt, waitingAt } from "../story/timeline";
import { SpeechReader } from "./Reader";
import { hours, people, percent, shortText, span } from "./words";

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
      <aside className="panel" aria-label="派车面板">
        <div className="answer">
          <h2>不用派巴士</h2>
          <button type="button" className="close" onClick={onClose}>收起</button>
          <p>会经过这一段的人都能改搭其他线，多花不超过 15 分钟。</p>
          {warnings}
        </div>
        {children}
      </aside>
    );
  }

  return (
    <aside className="panel" aria-label="派车面板">
      <div className="answer">
        <h2 aria-live="polite">{shortText(plan, day.trusted)}</h2>
        <button type="button" className="close" onClick={onClose}>收起</button>
        <p>
          {day.trusted ? "最忙时需要" : "照现有的资料，最忙时需要"} {span(plan.busesNeeded)} 辆，手上有 {owned} 辆。
          {day.trusted && plan.busesNeeded.max === 0 && "接驳列车载得完。"}
          {plan.busesNeeded.min !== plan.busesNeeded.max && "少的是来回都载满，多的是只有一边载满。"}
        </p>
        {day.shuttle?.crosses && (
          <p className="with-train">{s.trainEveryMin === null ? "没有接驳列车，全部靠巴士" : `含接驳列车，${s.trainEveryMin} 分钟一班，一列 ${s.trainCapacity} 人`}</p>
        )}
        {warnings}
      </div>
      <div className="tabs" role="tablist">
        {([["plan", "派车方案"], ["facts", "假设与真实数据"]] as const).map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{name}</button>
        ))}
      </div>
      {tab === "plan" ? (
      <>
      {children}
      <section>
        <h3>手上的巴士</h3>
        <SpeechReader settings={s} cycleLimit={limits.busCycleMin} onConfirm={onChange} />
        <div className="batch">
          <Count label="现在几辆" value={s.buses[0]!.count} max={MOST_BUSES} onChange={(count) => setBatch(0, { count })} />
          辆，现在就能派
        </div>
        {s.buses.slice(1).map((b, i) => (
          <div className="batch" key={i}>
            <Count label={`晚到第 ${i + 1} 批几辆`} value={b.count} max={MOST_BUSES} onChange={(count) => setBatch(i + 1, { count })} />
            辆，
            <Count label={`晚到第 ${i + 1} 批几分钟后到`} value={b.arrivesAt} max={180} step={10} onChange={(arrivesAt) => setBatch(i + 1, { arrivesAt })} />
            分钟后到
            <button type="button" className="text" onClick={() => set({ buses: s.buses.filter((_, j) => j !== i + 1) })}>删掉</button>
          </div>
        ))}
        {s.buses.length < 4 && (
          <button type="button" className="text" onClick={() => set({ buses: [...s.buses, { count: 3, arrivesAt: 20 }] })}>
            加一批晚到的
          </button>
        )}
        <p className="note">
          {sandbox ? (day.example ? `示范：先当作有 ${day.example} 辆，就是算出来的最少需要。请改成你手上真的有几辆。` : "照现有的资料算出来不用巴士，所以先当作 0 辆。") : day.knownBuses === null ? `当天有几辆：不知道，先当作 0 辆。${day.busNote}。` : `当天：${day.busNote}。`}
        </p>
        <fieldset className="choice">
          <legend>预计还要修多久</legend>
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
        <button type="button" className="cut wide" onClick={onBuses}>看巴士怎么派</button>
      ) : (
        <Sending plan={plan} stations={stations} settings={s} minute={minute} clock={clock} />
      )}
      <p className="note assumed">
        假设：来回 {s.busCycleMin} 分钟，{percent(s.cityShare)} 往市中心。
        <button type="button" className="text" onClick={() => setTab("facts")}>改假设</button>
      </p>
      </>
      ) : (
      <>
      <section>
        <h3>假设，不是量出来的</h3>
        <Slide label="巴士来回一趟" value={s.busCycleMin} limit={limits.busCycleMin} step={5} show={(x) => `${x} 分钟`} note={day.cycleNote} onChange={(busCycleMin) => set({ busCycleMin })} />
        <Slide label="往市中心的人" value={s.cityShare} limit={limits.cityShare} step={0.05} show={percent} note="没有资料，早上通常较多" onChange={(cityShare) => set({ cityShare })} />
        {sandbox && (
          <fieldset className="choice">
            <legend>接驳列车</legend>
            {TRAIN_CHOICES.map((every) => (
              <label key={every}>
                <input type="radio" name="train" checked={s.trainEveryMin === every} onChange={() => set({ trainEveryMin: every })} />
                <span>{every === null ? "没有" : `${every} 分钟`}</span>
              </label>
            ))}
          </fieldset>
        )}
        {day.shuttle?.crosses && s.trainEveryMin !== null && <Slide label="接驳列车一列载" value={s.trainCapacity} limit={limits.trainCapacity} step={8} show={(x) => `${x} 人`} note="当天的车型不明" onChange={(trainCapacity) => set({ trainCapacity })} />}
        <fieldset className="choice">
          <legend>一辆巴士载</legend>
          {limits.busSeats.map((seats, i) => (
            <label key={seats}>
              <input type="radio" name="seats" checked={s.busSeats === seats} onChange={() => set({ busSeats: seats })} />
              <span>{i ? "双层" : "单层"} {seats} 人</span>
            </label>
          ))}
        </fieldset>
        {assumedChanged && (
          <button
            type="button"
            className="text"
            onClick={() => onChange({ ...defaults, buses: s.buses, durationMin: s.durationMin })}
          >
            改回原本的假设
          </button>
        )}
      </section>

      <section>
        <h3>当天真实的数字</h3>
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
      <h3>三种派法，最多时几人在等</h3>
      <ul className="rivals">
        {rivals.map((r, i) => (
          <li key={r.name} className={i === 0 ? "ours" : undefined}>
            <span>{r.name}</span>
            <strong>{people(r.most)}</strong>
            <i style={{ width: `${(100 * r.most) / longest}%` }} />
            <small>{end} 剩 {people(r.atEnd)}</small>
          </li>
        ))}
      </ul>
      <p className="note">{longest === 1 ? "没有人要等。" : same ? "这个数量下，三种派法一样。" : "越短越好。后两种只是对照，不代表调度员真的这样派。"}</p>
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
      <h3>{clock(step.at)} 至 {clock(next)} 派去哪里</h3>
      <table>
        <thead><tr><th>站</th><th>巴士</th><th>在等的人</th></tr></thead>
        <tbody>
          {stations.map((p) => (
            <tr key={p.gate}>
              <th scope="row">{p.name}</th>
              <td>{step.buses.get(p.gate)}</td>
              <td>{people(waitingAt(plan, p.gate, minute))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {spare > 0 && <p className="note">{spare} 辆留作后备，不用派也载得完。</p>}
    </section>
  );
}

/** 闸机真的录到的变化，不是派车方案的效果 */
function Real({ day: { id, change } }: { day: Day }) {
  if (id === "A") {
    return (
      <>
        <p>
          少了约 {people(Math.round((REAL_TRIPS.usual - REAL_TRIPS.actual) / 100) * 100)} 趟行程，约 {percent(1 - REAL_TRIPS.actual / REAL_TRIPS.usual)}。
        </p>
        <p className="note">
          平常约 {people(REAL_TRIPS.usual)} 趟用到这一段，当天 {people(REAL_TRIPS.actual)} 趟，只算 Kelana Jaya 线内。这不是派车方案的效果。
        </p>
      </>
    );
  }
  if (!change) return <p className="note">这是假设的断线，用平常工作日的人数，没有真实数字可以对照。</p>;
  return (
    <>
      <p>没路可转的行程少了 {percent(-change.bridge)}，有路可转的少了 {percent(-change.reroute)}。</p>
      <p className="note">整天的闸机人数跟平常比，只看出事的线。这不是派车方案的效果。</p>
    </>
  );
}

function Count({ label, value, max, step = 1, onChange }: { label: string; value: number; max: number; step?: number; onChange: (n: number) => void }) {
  const change = (n: number) => {
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(0, Math.round(n))));
  };
  return (
    <span className="count">
      <button type="button" aria-label={`${label}：减少`} disabled={value <= 0} onClick={() => change(value - step)}>−</button>
      <input type="number" inputMode="numeric" aria-label={label} min={0} max={max} value={value} onChange={(e) => change(e.currentTarget.valueAsNumber)} />
      <button type="button" aria-label={`${label}：增加`} disabled={value >= max} onClick={() => change(value + step)}>+</button>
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
