/** 文字和面板占掉哪些地方。数字跟着 style.css 的断点，改了样式要一起改。 */
import type { Safe, Size } from "../scene/camera";

export const isPhone = (s: Size): boolean => s.width < 700;
export const isSmall = (s: Size): boolean => s.width < 1500 || s.height < 850;
/** 太窄时面板会盖满画面，不用让 */
const panelWidth = (s: Size): number => (s.width < 900 ? 0 : isSmall(s) ? 352 : 400);

/** open：0 = 右边没有面板，1 = 有 */
export function replaySafe(size: Size, open: 0 | 1): Safe {
  if (isPhone(size)) return { left: 62, right: 62, top: Math.min(200, size.height * 0.24), bottom: Math.min(410, size.height * 0.56) };
  // 上面要放导航和柱子顶的大数字，下面要放标题、时间轴和断口的字
  const [side, top, bottom] = isSmall(size) ? [100, 150, 270] : [140, 200, 305];
  return { left: side, right: side + open * panelWidth(size), top, bottom };
}

/** 90 秒故事的字更大，长度跟着画面高度走 */
export function talkSafe(size: Size, open: 0 | 1): Safe {
  const u = size.height / 1080;
  return { left: 190 * u, right: (open ? 850 : 190) * u, top: 190 * u, bottom: 400 * u };
}
