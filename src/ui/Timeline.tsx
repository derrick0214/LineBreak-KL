import { type CSSProperties, useEffect } from "react";
import { CHAPTERS, DURATION } from "../story/timeline";
import type { Player } from "./usePlayer";

export function Timeline({ player: { t, playing, seek, toggle }, chapter }: { player: Player; chapter: number }) {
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
      <button type="button" className="play" onClick={toggle} aria-label={playing ? "暂停" : "播放"}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4l13 8-13 8z" />}
        </svg>
      </button>
      <div className="track">
        <input
          type="range"
          min={0}
          max={DURATION}
          step={0.1}
          value={t}
          onChange={(e) => seek(e.currentTarget.valueAsNumber)}
          aria-label="时间轴"
          aria-valuetext={`第 ${Math.floor(t)} 秒，${CHAPTERS[chapter]!.title}`}
          style={{ "--done": `${(100 * t) / DURATION}%` } as CSSProperties}
        />
        <div className="chapters">
          {CHAPTERS.map((c, i) => (
            <button
              key={c.title}
              type="button"
              style={{ flexGrow: c.end - c.start }}
              aria-current={i === chapter ? "step" : undefined}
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
