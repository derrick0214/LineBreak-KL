/** The demo video over the whole page, with subtitles in three languages. */
import { useEffect, useRef, useState } from "react";
import { PACKED } from "../scene/pack";
import text from "./demo-text.json";

/** VP9 keeps the fine streets sharp. H.264 at a similar size blurs them, so it is only for devices that cannot play VP9 */
const SHARP = 'video/mp4; codecs="vp09.00.40.08, mp4a.40.2"';

/** Change it with the film, or browsers that saw the old one show it with the new subtitles */
const FILM = "3";

/** The offline file finds the video next to itself in the same folder */
export const DemoFiles = () =>
  PACKED ? <source src="LineBreak-KL-demo.mp4" /> : (
    <>
      <source src={`/demo-sharp.mp4?${FILM}`} type={SHARP} />
      <source src={`/demo.mp4?${FILM}`} type="video/mp4" />
    </>
  );

type Language = keyof typeof text.subtitles;
const LANGUAGES = Object.keys(text.subtitles) as Language[];

/** From, to, the words, and where they stand when the bottom is taken: centre, width and height in percent of the picture */
type Cue = [number, number, string, [number, number, number]?];

/** Adds the subtitles near the bottom, below the picture's own words */
function addTrack(video: HTMLVideoElement, language: Language): TextTrack {
  const track = video.addTextTrack("subtitles", text.languages[language], language);
  for (const [from, to, words, place] of text.subtitles[language] as Cue[]) {
    const wide = words.replace(/[\u2e80-\uffff]/g, "$&$&").length; // A Chinese character is as wide as two letters
    const fits = place && !(innerWidth <= 700 && wide > place[1] * 0.8); // Letters are larger on phones, and a long line would be cut off
    const [position, size, line] = fits ? place : [50, 100, 91];
    const cue = new VTTCue(from, to, words);
    cue.snapToLines = false;
    Object.assign(cue, { position, size, line });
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

  return (
    <dialog
      ref={dialog}
      className="demo"
      aria-label="Demo video"
      onClose={onClose}
      onKeyDown={(e) => e.stopPropagation()} // Space belongs to the video now, not to the map behind it
    >
      <video ref={video} controls playsInline preload="metadata" aria-label="Demo video"><DemoFiles /></video>
      <div className="demo-bar">
        <div role="group" aria-label="Subtitles">
          {LANGUAGES.map((l) => <button key={l} type="button" lang={l} aria-pressed={language === l} onClick={() => setLanguage(l)}>{text.languages[l]}</button>)}
          <button type="button" aria-pressed={language === null} onClick={() => setLanguage(null)}>No subtitles</button>
        </div>
        <p className="note">Simulation, not live counts. The voice is AI-generated. Student project, not affiliated with Rapid KL.</p>
        <button type="button" className="demo-close" onClick={() => dialog.current!.close()}>Close</button>
      </div>
    </dialog>
  );
}
