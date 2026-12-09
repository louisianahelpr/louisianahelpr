import { MOVING_DAY_PARAM } from "@/lib/declutter/movingDayJob";
import { MATCHMAKER_PARAM } from "@/lib/matchmakerLink";

/**
 * JOB-063 (deep audit 12-03): a Repost or any prefilled link keeps its param in the address, so a refresh ran the
 * prefill again over what the poster had changed, and autosave then wrote the old values over the draft too. Each
 * prefill now leaves a mark for this tab (sessionStorage) once it has filled the form; a reload of the same link
 * finds the mark and opens the kept draft (the poster's edits) instead of filling the form again.
 * Not a Declutter "Add a Helpr" link (declutterOrder) or a haul-away: those are never saved as a draft
 * (useDeclutterIntent), so a kept draft there would be some other post.
 * Guard: src/test/fixQueue1203/q4-67.test.tsx.
 */
const PREFILL_PARAMS = ["rebook", "turnover", "maintenance", MATCHMAKER_PARAM, MOVING_DAY_PARAM] as const;
const MARK_PREFIX = "pj-prefilled:";

/** The link's prefill, as "<param>:<the whole link's query>" (a matchmaker link is always mm=1), or null when none. */
export function prefillKey(searchParams: URLSearchParams): string | null {
  for (const param of PREFILL_PARAMS) {
    const value = searchParams.get(param);
    if (value) return `${param}:${searchParams.toString()}`;
  }
  return null;
}

/** This tab already filled the form from this link. */
export function wasPrefilled(searchParams: URLSearchParams): boolean {
  const key = prefillKey(searchParams);
  if (!key) return false;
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
