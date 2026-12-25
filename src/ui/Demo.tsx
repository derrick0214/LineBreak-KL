/** The demo video in a window on top of the page, with chapters and subtitles in three languages. */
import { useEffect, useRef, useState } from "react";
import { PACKED } from "../scene/pack";
import text from "./demo-text.json";

/** The offline file finds the video next to itself in the same folder */
export const DEMO_VIDEO = PACKED ? "LineBreak-KL-demo.mp4" : "/demo.mp4";

type Language = keyof typeof text.subtitles;
const LANGUAGES = Object.keys(text.subtitles) as Language[];

/** Adds the subtitles below the picture's own words, in the black strip at the bottom */
function addTrack(video: HTMLVideoElement, language: Language): TextTrack {
  const track = video.addTextTrack("subtitles", text.languages[language], language);
  for (const [from, to, words] of text.subtitles[language] as [number, number, string][]) {
    const cue = new VTTCue(from, to, words);
    cue.snapToLines = false;
    cue.line = 90.5;
    track.addCue(cue);
  }
  return track;
}

export function Demo({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [language, setLanguage] = useState<Language | null>("en");

  useEffect(() => {
    dialog.current!.showModal();
    video.current!.play().catch(() => {}); // Some browsers want one more press. The play button is there
  }, []);

  useEffect(() => {
    const v = video.current!;
    for (const track of v.textTracks) track.mode = "disabled";
    if (!language) return;
    const track = [...v.textTracks].find((t) => t.language === language) ?? addTrack(v, language);
    track.mode = "showing";
  }, [language]);

  const jump = (second: number) => {
    video.current!.currentTime = second + 0.05;
    void video.current!.play();
  };
  return (
    <dialog
      ref={dialog}
      className="demo"
      aria-label="Demo video"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && dialog.current!.close()}
      onKeyDown={(e) => e.stopPropagation()} // Space belongs to the video now, not to the map behind it
    >
      <video ref={video} src={DEMO_VIDEO} controls playsInline preload="metadata" aria-label="Demo video" />
      <div className="demo-bar">
        <div role="group" aria-label="Chapters">
          {(text.chapters as [string, number][]).map(([name, second]) => <button key={name} type="button" onClick={() => jump(second)}>{name}</button>)}
        </div>
        <div role="group" aria-label="Subtitles">
          {LANGUAGES.map((l) => <button key={l} type="button" lang={l} aria-pressed={language === l} onClick={() => setLanguage(l)}>{text.languages[l]}</button>)}
          <button type="button" aria-pressed={language === null} onClick={() => setLanguage(null)}>No subtitles</button>
        </div>
        <button type="button" className="demo-close" onClick={() => dialog.current!.close()}>Close</button>
      </div>
      <p className="note">Simulation, not live counts. The voice is AI-generated. Student project, not affiliated with Rapid KL.</p>
    </dialog>
  );
}
