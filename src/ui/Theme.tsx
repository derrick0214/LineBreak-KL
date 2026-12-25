/** 白天和夜晚切换。打开时是夜晚；选过就记在这台电脑的浏览器里。 */
import { useCallback, useLayoutEffect, useState } from "react";
import { DAY, NIGHT, type Tone } from "../scene/palette";

const KEY = "linebreak-theme";

/** 有些浏览器不给存东西，那就每次都从夜晚开始 */
function saved(): Tone {
  try {
    return localStorage.getItem(KEY) === "day" ? DAY : NIGHT;
  } catch {
    return NIGHT;
  }
}

export interface Theme {
  tone: Tone;
  flip: () => void;
}

export function useTheme(): Theme {
  const [tone, setTone] = useState(saved);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = tone.name;
  }, [tone]);
  const flip = useCallback(() => {
    const next = tone === DAY ? NIGHT : DAY;
    try {
      localStorage.setItem(KEY, next.name);
    } catch {
      // 记不住也能切换
    }
    setTone(next);
  }, [tone]);
  return { tone, flip };
}

export function ThemeButton({ tone, flip }: Theme) {
  const label = tone.name === "day" ? "Switch to night colours" : "Switch to day colours";
  return (
    <button type="button" className="theme" aria-label={label} title={label} onClick={flip}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {tone.name === "day" ? <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" /> : <><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></>}
      </svg>
    </button>
  );
}
