/** Paste text -> AI fills the form -> a person checks -> confirm. Without AI the same form is filled in by hand. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { draftOfNotice, EMPTY_NOTICE, type NoticeDraft, type NoticeReading, type NoticeStatus, sectionOfNotice } from "../reading/notice";
import { applySpeech, draftOf, EMPTY_SPEECH, reallySaid, type SpeechDraft, type SpeechReading } from "../reading/speech";
import { KJ_STATIONS, type KjStation } from "../reading/stations";
import type { Settings } from "../story/incident";
import { askAi, useAi } from "./useReading";

/** For people without a notice at hand. We wrote it ourselves, it is not an official text. The turn-back stations follow the notices of 26 November. */
export const EXAMPLE_NOTICE = "Laluan Kelana Jaya: Tren dari Gombak berpatah balik di stesen Lembah Subang. Tren dari Putra Heights berpatah balik di stesen Subang Jaya. Bas perantara disediakan antara dua stesen ini.";

interface AskProps<T> {
  kind: "speech" | "notice";
  label: string;
  placeholder: string;
  /** An example filled in with one click */
  example?: string;
  onRead: (reading: T, original: string) => void;
  onManual: () => void;
}

function Ask<T>({ kind, label, placeholder, example, onRead, onManual }: AskProps<T>) {
  const ai = useAi(kind);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // If the user switches to filling it in by hand, ignore the late answer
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
        <textarea rows={kind === "notice" ? 5 : 3} value={text} placeholder={placeholder} disabled={busy} onChange={(e) => setText(e.currentTarget.value)} />
      </label>
      <div className="row">
        {ai.ready && (
          <button type="button" className="cut" disabled={busy || !text.trim()} onClick={() => void ask()}>
            {busy ? "Reading" : "Let AI fill the form"}
          </button>
        )}
        <button type="button" className="text" onClick={onManual}>Fill it in myself</button>
      </div>
      {ai.ready && example && !busy && (text === example ? (
        <p className="note">We wrote this example. It is not an official notice.</p>
      ) : !text && (
        <p className="note">No notice at hand? <button type="button" className="text" onClick={() => setText(example)}>Try an example</button></p>
      ))}
      {busy && <p className="note" role="status">Usually a few seconds, sometimes over a minute. In a hurry? Fill it in yourself.</p>}
      {error && <p className="warning" role="alert">{error}</p>}
      {ai.ready === false && <p className="note">AI is not available. Filling it in yourself works the same.</p>}
      {ai.ready && <p className="note">Text is sent to ILMU for processing. Do not include personal details.</p>}
      {ai.ready && !ai.examined && <p className="note">The AI has not passed a blind test on this. Check every field.</p>}
    </div>
  );
}

/** The words the AI quoted, with a warning if they are not in the original */
function Quote({ original, quote }: { original: string | null; quote: string | null }) {
  if (original === null || quote === null) return null;
  return reallySaid(original, quote) ? <span className="note">“{quote}”</span> : <span className="doubt">“{quote}” is not in the original. Please check</span>;
}

/** Shows at a glance who filled it in */
const Source = ({ original, unsure }: { original: string | null; unsure: string | null }) =>
  original === null ? null : (
    <>
      <p className="note original">Original: {original}</p>
      {unsure && <p className="warning">{/[\u4e00-\u9fff]/.test(unsure) ? "The AI is not sure. Its note, in Chinese: " : "The AI is not sure: "}{unsure}</p>}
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
  if (!open) return <button type="button" className="text" onClick={() => setOpen(true)}>Fill in from one sentence</button>;
  const close = () => {
    setForm(null);
    setOpen(false);
  };
  if (!form) {
    return (
      <Ask<SpeechReading>
        kind="speech"
        label="What did the controller say?"
        placeholder="English, Malay, Chinese or mixed. For example: 12 buses left, 3 of them 20 minutes away"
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
    <form className="check" aria-label="Check" onSubmit={(e) => { e.preventDefault(); if (next) { onConfirm(next); close(); } }}>
      <Source original={original} unsure={reading?.unsure ?? null} />
      {row("Buses now", draft.now, "buses", reading?.now_quote ?? null, (now) => edit({ now }))}
      {draft.arriving.map((b, i) => {
        const change = (c: Partial<typeof b>) => edit({ arriving: draft.arriving.map((x, j) => (j === i ? { ...x, ...c } : x)) });
        return (
          <Row key={i} name={`Later batch ${i + 1}`} quote={<Quote original={original} quote={reading?.arriving[i]?.quote ?? null} />}>
            <Blank name={`Later batch ${i + 1}: buses`} value={b.buses} onChange={(buses) => change({ buses })} /> buses, in{" "}
            <Blank name={`Later batch ${i + 1}: minutes away`} value={b.inMin} onChange={(inMin) => change({ inMin })} /> min{" "}
            <button type="button" className="text" onClick={() => setForm({ ...form, draft: { ...draft, arriving: draft.arriving.filter((_, j) => j !== i) }, reading: reading && { ...reading, arriving: reading.arriving.filter((_, j) => j !== i) } })}>Remove</button>
          </Row>
        );
      })}
      <button type="button" className="text" onClick={() => edit({ arriving: [...draft.arriving, { buses: "", inMin: "" }] })}>Add a later batch</button>
      {row("Repair time", draft.duration, "min", reading?.duration_quote ?? null, (duration) => edit({ duration }))}
      {row("Bus round trip", draft.roundTrip, "min", reading?.round_trip_quote ?? null, (roundTrip) => edit({ roundTrip }))}
      <p className="note">Blank means unknown. The panel keeps its current number.</p>
      {errors.map((e) => <p key={e} className="warning">{e}</p>)}
      <Buttons ok={next !== null} yes="Confirm and use" onBack={close} />
    </form>
  );
}

const STATUS_NAMES: Record<NoticeStatus, string> = { split: "Trains turn back at both ends", slow: "Slow, but still running through", restored: "Restored", info: "Something else" };

export function NoticeReader({ onConfirm }: { onConfirm: (section: [string, string]) => void }) {
  const [form, setForm] = useState<{ draft: NoticeDraft; reading: NoticeReading | null; original: string | null } | null>(null);
  if (!form) {
    return (
      <Ask<NoticeReading>
        kind="notice"
        label="Or paste an official notice (Kelana Jaya line only)"
        placeholder="Paste the full notice here"
        example={EXAMPLE_NOTICE}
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
      <option value="">Unknown</option>
      {KJ_STATIONS.map((s) => <option key={s}>{s}</option>)}
    </select>
  );
  return (
    <form className="check" aria-label="Check" onSubmit={(e) => { e.preventDefault(); if (section) onConfirm(section); }}>
      <Source original={original} unsure={reading?.unsure ?? null} />
      {original === null && <p className="note">Kelana Jaya line only, from Gombak to Putra Heights.</p>}
      <Row wide name="Status now" quote={<Quote original={original} quote={reading?.status_quote ?? null} />}>
        <select aria-label="Status now" value={draft.status} onChange={(e) => edit({ status: e.currentTarget.value as NoticeStatus | "" })}>
          <option value="">Unknown</option>
          {Object.entries(STATUS_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Row>
      {draft.status === "split" && (
        <>
          <Row wide name="Trains from Gombak turn back at" quote={<Quote original={original} quote={reading?.from_gombak_quote ?? null} />}>
            {stations("Trains from Gombak turn back at", draft.fromGombak, (fromGombak) => edit({ fromGombak }))}
          </Row>
          <Row wide name="Trains from Putra Heights turn back at" quote={<Quote original={original} quote={reading?.from_putra_quote ?? null} />}>
            {stations("Trains from Putra Heights turn back at", draft.fromPutra, (fromPutra) => edit({ fromPutra }))}
          </Row>
          {reading?.bus && <p className="note">The notice says shuttle buses run from {reading.bus.from} to {reading.bus.to}.</p>}
        </>
      )}
      {problem && <p className={draft.status === "" ? "note" : "warning"}>{problem}</p>}
      <Buttons ok={section !== null} yes="Confirm and cut" onBack={() => setForm(null)} />
    </form>
  );
}

/** wide: the label goes on top so the list has room for its full text */
const Row = ({ name, quote, wide, children }: { name: string; quote: ReactNode; wide?: boolean; children: ReactNode }) => (
  <div className={wide ? "field wide" : "field"}>
    <span>{name}</span>
    <div>{children}</div>
    {quote}
  </div>
);

const Blank = ({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) => (
  <input type="text" inputMode="numeric" aria-label={name} placeholder="?" value={value} onChange={(e) => onChange(e.currentTarget.value)} />
);

const Buttons = ({ ok, yes, onBack }: { ok: boolean; yes: string; onBack: () => void }) => (
  <div className="row">
    <button type="submit" className="cut" disabled={!ok}>{yes}</button>
    <button type="button" className="text" onClick={onBack}>Cancel</button>
  </div>
);
