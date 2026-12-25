/** 贴文字 -> AI 填表 -> 人核对 -> 确认。没有 AI 时，同一张表自己填。 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { draftOfNotice, EMPTY_NOTICE, type NoticeDraft, type NoticeReading, type NoticeStatus, sectionOfNotice } from "../reading/notice";
import { applySpeech, draftOf, EMPTY_SPEECH, reallySaid, type SpeechDraft, type SpeechReading } from "../reading/speech";
import { KJ_STATIONS, type KjStation } from "../reading/stations";
import type { Settings } from "../story/incident";
import { askAi, useAi } from "./useReading";

interface AskProps<T> {
  kind: "speech" | "notice";
  label: string;
  placeholder: string;
  onRead: (reading: T, original: string) => void;
  onManual: () => void;
}

function Ask<T>({ kind, label, placeholder, onRead, onManual }: AskProps<T>) {
  const ai = useAi(kind);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // 等的时候改成自己填，AI 晚到的答案就不要了
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const ask = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const reading = await askAi<T>(kind, text);
      if (!gone.current) onRead(reading, text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ask">
      <label>
        {label}
        <textarea rows={kind === "notice" ? 5 : 2} value={text} placeholder={placeholder} disabled={busy} onChange={(e) => setText(e.currentTarget.value)} />
      </label>
      <div className="row">
        {ai.ready && (
          <button type="button" className="cut" disabled={busy || !text.trim()} onClick={() => void ask()}>
            {busy ? "正在读" : "让 AI 填表"}
          </button>
        )}
        <button type="button" className="text" onClick={onManual}>自己填表</button>
      </div>
      {busy && <p className="note" role="status">通常几秒，偶尔超过一分钟。急的话可以自己填。</p>}
      {error && <p className="warning" role="alert">{error}</p>}
      {ai.ready === false && <p className="note">现在没有 AI，自己填也一样能算。</p>}
      {ai.ready && <p className="note">文字会送去 ILMU 处理，不要写个人资料。</p>}
      {ai.ready && !ai.examined && <p className="note">AI 还没通过盲测，每一格都要核对。</p>}
    </div>
  );
}

/** AI 引的原话；原话里找不到就警告 */
function Quote({ original, quote }: { original: string | null; quote: string | null }) {
  if (original === null || quote === null) return null;
  return reallySaid(original, quote) ? <span className="note">“{quote}”</span> : <span className="doubt">原话里找不到“{quote}”，请核对</span>;
}

/** 看一眼就知道是谁填的 */
const Source = ({ original, unsure }: { original: string | null; unsure: string | null }) =>
  original === null ? null : (
    <>
      <p className="note original">原话：{original}</p>
      {unsure && <p className="warning">AI 拿不准：{unsure}</p>}
    </>
  );

interface SpeechProps {
  settings: Settings;
  cycleLimit: readonly [number, number];
  onConfirm: (s: Settings) => void;
}

export function SpeechReader({ settings, cycleLimit, onConfirm }: SpeechProps) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<{ draft: SpeechDraft; reading: SpeechReading | null; original: string | null } | null>(null);
  if (!open) return <button type="button" className="text" onClick={() => setOpen(true)}>用一句话填</button>;
  const close = () => {
    setForm(null);
    setOpen(false);
  };
  if (!form) {
    return (
      <Ask<SpeechReading>
        kind="speech"
        label="调度员说了什么"
        placeholder="例如：现在只剩 12 辆，3 辆 20 分钟后才到"
        onRead={(reading, original) => setForm({ draft: draftOf(reading), reading, original })}
        onManual={() => setForm({ draft: EMPTY_SPEECH, reading: null, original: null })}
      />
    );
  }
  const { draft, reading, original } = form;
  const edit = (change: Partial<SpeechDraft>) => setForm({ ...form, draft: { ...draft, ...change } });
  const { settings: next, errors } = applySpeech(draft, settings, cycleLimit);
  const row = (name: string, value: string, unit: string, quote: string | null, set: (v: string) => void) => (
    <Row name={name} quote={<Quote original={original} quote={quote} />}>
      <Blank name={name} value={value} onChange={set} /> {unit}
    </Row>
  );
  return (
    <form className="check" aria-label="核对" onSubmit={(e) => { e.preventDefault(); if (next) { onConfirm(next); close(); } }}>
      <Source original={original} unsure={reading?.unsure ?? null} />
      {row("现在几辆", draft.now, "辆", reading?.now_quote ?? null, (now) => edit({ now }))}
      {draft.arriving.map((b, i) => {
        const change = (c: Partial<typeof b>) => edit({ arriving: draft.arriving.map((x, j) => (j === i ? { ...x, ...c } : x)) });
        return (
          <Row key={i} name={`晚到第 ${i + 1} 批`} quote={<Quote original={original} quote={reading?.arriving[i]?.quote ?? null} />}>
            <Blank name={`晚到第 ${i + 1} 批几辆`} value={b.buses} onChange={(buses) => change({ buses })} /> 辆{" "}
            <Blank name={`晚到第 ${i + 1} 批几分钟后到`} value={b.inMin} onChange={(inMin) => change({ inMin })} /> 分钟后
            <button type="button" className="text" onClick={() => setForm({ ...form, draft: { ...draft, arriving: draft.arriving.filter((_, j) => j !== i) }, reading: reading && { ...reading, arriving: reading.arriving.filter((_, j) => j !== i) } })}>删掉</button>
          </Row>
        );
      })}
      <button type="button" className="text" onClick={() => edit({ arriving: [...draft.arriving, { buses: "", inMin: "" }] })}>加一批晚到的</button>
      {row("还要修多久", draft.duration, "分钟", reading?.duration_quote ?? null, (duration) => edit({ duration }))}
      {row("巴士来回一趟", draft.roundTrip, "分钟", reading?.round_trip_quote ?? null, (roundTrip) => edit({ roundTrip }))}
      <p className="note">空着就是不知道，会沿用面板现在的数字。</p>
      {errors.map((e) => <p key={e} className="warning">{e}</p>)}
      <Buttons ok={next !== null} yes="确认，放进面板" onBack={close} />
    </form>
  );
}

const STATUS_NAMES: Record<NoticeStatus, string> = { split: "列车在两端折返", slow: "列车慢，但还通", restored: "已经恢复", info: "其他" };

export function NoticeReader({ onConfirm }: { onConfirm: (section: [string, string]) => void }) {
  const [form, setForm] = useState<{ draft: NoticeDraft; reading: NoticeReading | null; original: string | null } | null>(null);
  if (!form) {
    return (
      <Ask<NoticeReading>
        kind="notice"
        label="或者贴上官方公告（只支持 Kelana Jaya 线）"
        placeholder="把公告全文贴在这里"
        onRead={(reading, original) => setForm({ draft: draftOfNotice(reading), reading, original })}
        onManual={() => setForm({ draft: EMPTY_NOTICE, reading: null, original: null })}
      />
    );
  }
  const { draft, reading, original } = form;
  const edit = (change: Partial<NoticeDraft>) => setForm({ ...form, draft: { ...draft, ...change } });
  const { section, problem } = sectionOfNotice(draft);
  const stations = (name: string, value: KjStation | "", set: (v: KjStation | "") => void) => (
    <select aria-label={name} value={value} onChange={(e) => set(e.currentTarget.value as KjStation | "")}>
      <option value="">不知道</option>
      {KJ_STATIONS.map((s) => <option key={s}>{s}</option>)}
    </select>
  );
  return (
    <form className="check" aria-label="核对" onSubmit={(e) => { e.preventDefault(); if (section) onConfirm(section); }}>
      <Source original={original} unsure={reading?.unsure ?? null} />
      <Row name="现在怎样" quote={<Quote original={original} quote={reading?.status_quote ?? null} />}>
        <select aria-label="现在怎样" value={draft.status} onChange={(e) => edit({ status: e.currentTarget.value as NoticeStatus | "" })}>
          <option value="">不知道</option>
          {Object.entries(STATUS_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Row>
      {draft.status === "split" && (
        <>
          <Row name="Gombak 来的列车折返" quote={<Quote original={original} quote={reading?.from_gombak_quote ?? null} />}>
            {stations("Gombak 来的列车折返", draft.fromGombak, (fromGombak) => edit({ fromGombak }))}
          </Row>
          <Row name="Putra Heights 来的折返" quote={<Quote original={original} quote={reading?.from_putra_quote ?? null} />}>
            {stations("Putra Heights 来的折返", draft.fromPutra, (fromPutra) => edit({ fromPutra }))}
          </Row>
          {reading?.bus && <p className="note">公告说接驳巴士走 {reading.bus.from} 至 {reading.bus.to}。</p>}
        </>
      )}
      {problem && <p className={draft.status === "" ? "note" : "warning"}>{problem}</p>}
      <Buttons ok={section !== null} yes="确认，点断这一段" onBack={() => setForm(null)} />
    </form>
  );
}

const Row = ({ name, quote, children }: { name: string; quote: ReactNode; children: ReactNode }) => (
  <div className="field">
    <span>{name}</span>
    <div>{children}</div>
    {quote}
  </div>
);

const Blank = ({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) => (
  <input type="text" inputMode="numeric" aria-label={name} placeholder="？" value={value} onChange={(e) => onChange(e.currentTarget.value)} />
);

const Buttons = ({ ok, yes, onBack }: { ok: boolean; yes: string; onBack: () => void }) => (
  <div className="row">
    <button type="submit" className="cut" disabled={!ok}>{yes}</button>
    <button type="button" className="text" onClick={onBack}>不用了</button>
  </div>
);
