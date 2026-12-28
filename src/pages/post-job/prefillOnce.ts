import { MOVING_DAY_PARAM } from "@/lib/declutter/movingDayJob";
import { MATCHMAKER_PARAM } from "@/lib/matchmakerLink";
import { FINISH_POST_PARAM } from "./finishPostLink";

/**
 * JOB-063 (deep audit 12-03): a Repost or any prefilled link keeps its param in the address, so a refresh ran the
 * prefill again over what the poster had changed, and autosave then wrote the old values over the draft too. Each
 * prefill now leaves a mark for this tab (sessionStorage) once it has filled the form; a reload of the same link
 * finds the mark and opens the kept draft (the poster's edits) instead of filling the form again.
 * Not a Declutter "Add a Helpr" link (declutterOrder) or a haul-away: those are never saved as a draft
 * (useDeclutterIntent), so a kept draft there would be some other post.
 *
 * Review follow-up: the mark counts ONLY on a real reload of that same link, and only for the first Post a job
 * screen since the page loaded. Before, any later visit in the tab honoured it: Repost X, post it, start another
 * draft, Repost X again, and the other draft opened instead of the repost. A post that goes through and Start fresh
 * also clear every mark.
 * Guard: src/test/fixQueue1203/q4-67.test.tsx, src/test/fixQueue1203/q4-67-form.test.tsx.
 */
const PREFILL_PARAMS = ["rebook", FINISH_POST_PARAM, "turnover", "maintenance", MATCHMAKER_PARAM, MOVING_DAY_PARAM] as const;
const MARK_PREFIX = "pj-prefilled:";

/** Set once the first Post a job screen since the page loaded has gone: later screens are SPA visits, not reloads. */
let firstMountEnded = false;

/** The link's prefill, as "<param>:<the whole link's query>" (a matchmaker link is always mm=1), or null when none. */
function prefillKey(searchParams: URLSearchParams): string | null {
  for (const param of PREFILL_PARAMS) {
    const value = searchParams.get(param);
    if (value) return `${param}:${searchParams.toString()}`;
  }
  return null;
}

/** The page was reloaded, and the address it reloaded is this same prefilled link. */
function reloadedThisLink(key: string): boolean {
  try {
    const nav = performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== "reload") return false;
    return prefillKey(new URL(nav.name, window.location.href).searchParams) === key;
  } catch {
    return false; // no navigation timing: treated as a fresh visit, so the link fills the form
  }
}

/** This tab already filled the form from this link, and this is a reload of it (not a later visit). */
export function wasPrefilled(searchParams: URLSearchParams): boolean {
  const key = prefillKey(searchParams);
  if (!key || firstMountEnded || !reloadedThisLink(key)) return false;
  try {
    return sessionStorage.getItem(`${MARK_PREFIX}${key}`) === "1";
  } catch {
    return false; // storage blocked: the link fills the form as before
  }
}

/** Called once a prefill has filled the form. */
export function markPrefilled(searchParams: URLSearchParams): void {
  const key = prefillKey(searchParams);
  if (!key) return;
  try {
    sessionStorage.setItem(`${MARK_PREFIX}${key}`, "1");
  } catch {
    /* storage blocked or full: a reload fills the form again, as before */
  }
}

/** The Post a job screen unmounted: any later one in this page load is an SPA visit, never a reload. */
export function endPrefillFirstMount(): void {
  firstMountEnded = true;
}

/** A post went through, or the poster chose Start fresh: no link's mark stands any more. */
export function clearPrefillMarks(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(MARK_PREFIX)) keys.push(k);
    }
    for (const k of keys) sessionStorage.removeItem(k);
  } catch {
    /* storage blocked: there are no marks to clear */
  }
}

/** Tests only: a new page load (the module state a real reload starts with). */
export function resetPrefillPageLoadForTests(): void {
  firstMountEnded = false;
}
