import { useEffect, useRef, useState } from "react";

/** Seconds to dive to the break. The first flight from the whole peninsula takes longer */
export const DIVE_MS = 2400;
export const ARRIVE_MS = 3800;
/** Minutes per second while paused. A few frames per second are enough */
export const MINUTES_PER_SECOND = 1.4;
const FRAME_MS = 1000 / 40;

/** Dive from all of KL when the day changes: 0 to 1 */
export function useDive(key: string, ready: boolean, skip: boolean, length: number): number {
  const [dive, setDive] = useState({ key, done: 0 });
  useEffect(() => {
    if (!ready || skip) return;
    const start = performance.now();
    let id = requestAnimationFrame(function step(now) {
      const done = Math.min(1, Math.max(0, now - start) / length);
      setDive({ key, done });
      if (done < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [key, ready, skip]); // Do not change speed halfway
  return skip ? 1 : dive.key === key ? dive.done : 0;
}

/** Moves from one number to the next instead of jumping */
export function useGlide(to: number, skip: boolean, length = 900): number {
  const [now, setNow] = useState(to);
  const at = useRef(to);
  useEffect(() => {
    const from = at.current;
    if (skip || from === to) return;
    const start = performance.now();
    let id = requestAnimationFrame(function step(time) {
      const done = Math.min(1, Math.max(0, time - start) / length);
      at.current = done === 1 ? to : from + (to - from) * (1 - (1 - done) ** 3);
      setNow(at.current);
      if (done < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [to, skip]);
  return skip ? to : now;
}

/** Trains and dots keep moving while paused. Returns the extra minutes. */
export function useIdle(on: boolean): number {
  const [minutes, setMinutes] = useState(0);
  useEffect(() => {
    if (!on) return;
    setMinutes(0);
    let last = performance.now();
    let id = requestAnimationFrame(function step(now) {
      if (now - last >= FRAME_MS) {
        const passed = Math.min(0.1, (now - last) / 1000); // Do not jump far ahead after switching back to the tab
        last = now;
        setMinutes((m) => m + passed * MINUTES_PER_SECOND);
      }
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [on]);
  return on ? minutes : 0;
}
