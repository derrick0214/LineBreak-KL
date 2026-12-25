import { useEffect, useState } from "react";

/** 俯冲到断口要几秒；第一次从整个半岛飞下来，久一点 */
export const DIVE_MS = 2400;
export const ARRIVE_MS = 3800;
/** 停住时，画面每秒走几分钟；一秒画几格就够 */
const MINUTES_PER_SECOND = 1.4;
const FRAME_MS = 1000 / 40;

/** 换一场时，从整个 KL 俯冲下来：0 至 1 */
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
  }, [key, ready, skip]); // 飞到一半时不换速度
  return skip ? 1 : dive.key === key ? dive.done : 0;
}

/** 停住时，列车和光点还是继续走。回传另外走了几分钟。 */
export function useIdle(on: boolean): number {
  const [minutes, setMinutes] = useState(0);
  useEffect(() => {
    if (!on) return;
    setMinutes(0);
    let last = performance.now();
    let id = requestAnimationFrame(function step(now) {
      if (now - last >= FRAME_MS) {
        const passed = Math.min(0.1, (now - last) / 1000); // 切走再回来时不要跳一大段
        last = now;
        setMinutes((m) => m + passed * MINUTES_PER_SECOND);
      }
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [on]);
  return on ? minutes : 0;
}
