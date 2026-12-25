import { type CSSProperties, useEffect } from "react";
import { type Chapter, durationOf } from "../story/timeline";
import type { Player } from "./usePlayer";

interface Props {
  player: Player;
  chapters: readonly Chapter[];
  /** Which chapter is playing */
  index: number;
}

export function Timeline({ player: { t, playing, seek, toggle }, chapters, index }: Props) {
  const duration = durationOf(chapters);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  return (
    <div className="timeline">
      <button type="button" className="play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4l13 8-13 8z" />}
        </svg>
      </button>
      <div className="track">
        <input
          type="range"
          min={0}
          max={duration}
          step={0.1}
          value={t}
          onChange={(e) => seek(e.currentTarget.valueAsNumber)}
          aria-label="Timeline"
          aria-valuetext={`Second ${Math.floor(t)}, ${chapters[index]!.title}`}
          style={{ "--done": `${(100 * t) / duration}%` } as CSSProperties}
        />
        <div className="chapters">
          {chapters.map((c, i) => (
            <button
              key={c.title}
              type="button"
              style={{ flexGrow: c.end - c.start }}
              aria-current={i === index ? "step" : undefined}
              onClick={() => seek(c.start)}
            >
              {c.title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
