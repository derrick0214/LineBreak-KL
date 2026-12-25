import { useCallback, useEffect, useRef, useState } from "react";

export interface Player {
  t: number;
  playing: boolean;
  seek: (t: number) => void;
  toggle: () => void;
  play: () => void;
  pause: () => void;
}

/** start: the second it opens at. rests: it opens standing still at that second, so the first press of play starts from the beginning. */
export function usePlayer(duration: number, start: number, rests = true): Player {
  const [t, setT] = useState(start);
  const [playing, setPlaying] = useState(false);
  const now = useRef(start);

  const seek = useCallback(
    (to: number) => {
      now.current = Math.min(duration, Math.max(0, to));
      setT(now.current);
    },
    [duration],
  );
  const play = useCallback(() => {
    if (now.current >= duration || (rests && now.current === start)) seek(0); // Finished or just opened, so start over
    setPlaying(true);
  }, [duration, start, rests, seek]);
  const pause = useCallback(() => setPlaying(false), []);
  const toggle = useCallback(() => (playing ? setPlaying(false) : play()), [playing, play]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let id = requestAnimationFrame(function step(time) {
      seek(now.current + Math.max(0, time - last) / 1000);
      last = time;
      if (now.current >= duration) setPlaying(false);
      else id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, duration, seek]);

  return { t, playing, seek, toggle, play, pause };
}
