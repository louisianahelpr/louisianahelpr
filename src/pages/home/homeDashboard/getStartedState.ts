/**
 * Get started's saved state on this device (helpr_get_started_<id>): when it started and whether the member hid it.
 * Shared by the guide on Home and the "Get started" row in Customize (FTU-0095, fix queue 12-03: Hide had no way back
 * after the page changed), so this file stays small and imports nothing heavy.
 */
import { safeStorage } from "@/lib/safeStorage";

export const GUIDE_DAYS = 30;
export const getStartedKey = (userId: string) => `helpr_get_started_${userId}`;
export type GuideState = { startedAt: number; dismissed?: boolean };

/** Fired on window when the state changes in this tab, so a guide already on screen picks it up. */
export const GET_STARTED_EVENT = "helpr:get-started";

export function readState(userId: string): GuideState | null {
  try {
    const raw = safeStorage.getItem(getStartedKey(userId));
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof (v as GuideState).startedAt === "number" ? (v as GuideState) : null;
  } catch {
    return null; // blocked or malformed storage: treated as never started
  }
}

export function writeState(userId: string, s: GuideState) {
  try {
    safeStorage.setItem(getStartedKey(userId), JSON.stringify(s));
  } catch {
    /* best-effort: without it the guide shows only while Home's new-member block does */
  }
  try {
    window.dispatchEvent(new Event(GET_STARTED_EVENT));
  } catch {
    /* no window (tests outside a DOM) */
  }
}

/** Hidden, and still inside its 30 days, so showing it again really brings it back on Home. */
export function getStartedHidden(userId: string | undefined): boolean {
  if (!userId) return false;
  const s = readState(userId);
  return !!s?.dismissed && Date.now() - s.startedAt < GUIDE_DAYS * 86_400_000;
}

/** Brings a hidden Get started back: the same state without `dismissed`. */
export function showGetStarted(userId: string) {
  const s = readState(userId);
  writeState(userId, { startedAt: s?.startedAt ?? Date.now() });
}
