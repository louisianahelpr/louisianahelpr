/**
 * F052 (UI audit 11-09): a guest sees the heart on every Declutter card; pressing it opens sign-up, which says "Sign up
 * to save items." (signupSubtitle, ?reason=save_item) and brings them back here after. Its own tiny file so the Browse
 * grid pays for no sign-up code.
 */
import { safeStorage, trackKey } from "@/lib/safeStorage";

export const SAVE_ITEM_REASON = "save_item";

/**
 * FTU-0160: the item the guest's heart was on, kept across sign-up (and the email check), so the heart is saved for
 * them when they come back as a member (useWatchToggle takes it). The same storage rules as Jobs' rememberPendingSave
 * (jobIntent.ts): a tracked key, read once.
 */
const PENDING_SAVE_KEY = "helpr.pendingSaveDeclutterItem";
trackKey(PENDING_SAVE_KEY);

export function rememberPendingDeclutterSave(itemId: string): void {
  if (!itemId) return;
  safeStorage.setItem(PENDING_SAVE_KEY, itemId);
}

/** Read-and-clear the item a guest's heart was on. */
export function takePendingDeclutterSave(): string | null {
  const v = safeStorage.getItem(PENDING_SAVE_KEY);
  if (v) safeStorage.removeItem(PENDING_SAVE_KEY);
  return v || null;
}

/** Sign-up for a guest who pressed a heart, coming back to `here` (path + search) after. */
export function guestSaveHref(here: string): string {
  return `/signup?reason=${SAVE_ITEM_REASON}&redirect=${encodeURIComponent(here)}`;
}

/**
 * FTUD-66: the sign-up link for a guest's heart on one item. It comes back to the item with ?save=1, so the item is
 * saved even when the confirm email opens in Safari (the Facebook browser's stored pending save is not there).
 */
export function guestSaveItemHref(itemId: string): string {
  return guestSaveHref(`/declutter/item/${itemId}?save=1`);
}
