/** The real disruptions are folded into one button: hover and the dates slide out to the right, leave and they fold away. Touch and keyboard press it. */
import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { Story } from "../story/stories";

interface Props {
  stories: readonly Story[];
  /** Which day is on screen, null if none of them */
  current: string | null;
  onOpen: (slug: string) => void;
}

/** Do not fold away at once if the mouse slips out for a moment */
const LEAVE_MS = 160;

export function PastDays({ stories, current, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);

  const hover = (inside: boolean) => (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return; // Pressing and lifting a finger also counts as entering and leaving, so ignore those
    clearTimeout(leaving.current);
    if (inside) setOpen(true);
    else leaving.current = setTimeout(() => setOpen(false), LEAVE_MS);
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => !box.current!.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.code === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const seeing = stories.find((s) => s.slug === current);
  return (
    <div ref={box} className="past" data-open={open || undefined} onPointerEnter={hover(true)} onPointerLeave={hover(false)}>
      <button
        type="button"
        className="past-label"
        aria-expanded={open}
        aria-current={seeing ? "true" : undefined}
        onClick={(e) => (e.nativeEvent as unknown as globalThis.PointerEvent).pointerType !== "mouse" && setOpen(!open)}
      >
        <span className="what">Past disruptions</span>
        {seeing && !open && <span className="seeing">{seeing.date}</span>}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
      <div className="dates">
        <div>
          {stories.map(({ slug, date }) => (
            <button key={slug} type="button" aria-current={slug === current ? "true" : undefined} onClick={() => onOpen(slug)}>{date}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
