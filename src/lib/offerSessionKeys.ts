/**
 * The session-storage keys an offer refused for the poster's ID check leaves behind (FTU-1436 / FTU-1701, fix queue
 * 12-03): the Hire sheet's typed message and answer-by window (one per application), the "reopen this Hire sheet once
 * verified" note.
 *
 * The message is the poster's own words to a Helpr and may hold an address or a phone number, so sign-out clears all
 * of them (authSignOut.ts), and a shared device's next person never finds them in the same tab. No imports: the
 * sign-out path is on Login's first load.
 */
export const OFFER_DRAFT_PREFIX = "lh.offerDraft.";
export const OFFER_RESUME_KEY = "lh.offerResume";

export function clearOfferSessionKeys(): void {
  try {
    const drop: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && (k.startsWith(OFFER_DRAFT_PREFIX) || k === OFFER_RESUME_KEY)) drop.push(k);
    }
    for (const k of drop) sessionStorage.removeItem(k);
  } catch {
    // Storage blocked: nothing could have been saved there either.
  }
}
