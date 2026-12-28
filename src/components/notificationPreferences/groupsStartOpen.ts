/** Below this width the groups start folded (V-358: about seven phone screens of open switches). */
const PHONE_QUERY = "(max-width: 767px)";

/**
 * Whether a group on Notification settings starts open: always on a wider screen, and on a phone only when a link opens
 * the page at one spot (?show=declutter, ?show=job-alerts and the rest, useShowFollowScroll), so that spot is never
 * folded away. Its own file because the tab's loading frame (ProfileTabFallback) asks too, before the tab's code is here.
 */
export function groupsStartOpen(): boolean {
  if (typeof window === "undefined") return true;
  if (new URLSearchParams(window.location.search).has("show")) return true;
  return !(typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches);
}
