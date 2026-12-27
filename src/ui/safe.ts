/** What the text and the panel cover. The numbers follow the breakpoints in style.css, so change them together. */
import type { Safe, Size } from "../scene/camera";

export const isPhone = (s: Size): boolean => s.width < 700;
export const isSmall = (s: Size): boolean => s.width < 1500 || s.height < 850;
/** When it is too narrow the panel covers everything, so make no room */
const panelWidth = (s: Size): number => (s.width < 900 ? 0 : isSmall(s) ? 352 : 400);

/** open: 0 = nothing on the right, 1 = panel open */
export function replaySafe(size: Size, open: 0 | 1): Safe {
  if (isPhone(size)) return { left: 62, right: 62, top: Math.min(200, size.height * 0.24), bottom: Math.min(410, size.height * 0.56) };
  // The top needs room for the navigation and the big numbers, the bottom for the title, the timeline and the label of the break
  const [side, top, bottom] = isSmall(size) ? [100, 150, 270] : [140, 200, 305];
  return { left: side, right: side + open * panelWidth(size), top, bottom };
}

/** The cutting page. On a phone its description is folded away, so the map gets that room */
export function pickSafe(size: Size, open: 0 | 1): Safe {
  return isPhone(size) ? { left: 62, right: 62, top: 150, bottom: 110 } : replaySafe(size, open);
}

/** The story uses larger text, sized by the height of the screen */
export function talkSafe(size: Size, open: 0 | 1): Safe {
  // On a phone held upright the form sits on top and the words at the bottom, so the map gets the middle
  if (isPhone(size)) return { left: 66, right: 66, top: open ? 430 : 210, bottom: Math.min(270, size.height * 0.34) };
  const u = size.height / 1080;
  return { left: 190 * u, right: (open ? 850 : 190) * u, top: Math.max(190 * u, 130), bottom: 400 * u };
}
