import { useCallback, useEffect, useRef, useState } from "react";

export interface Player {
  t: number;
  playing: boolean;
  seek: (t: number) => void;
  toggle: () => void;
  play: () => void;
}

export function usePlayer(duration: number, start: number): Player {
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
    if (now.current >= duration) seek(0); // 播完了再按，就从头来
    setPlaying(true);
  }, [duration, seek]);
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

  return { t, playing, seek, toggle, play };
}
