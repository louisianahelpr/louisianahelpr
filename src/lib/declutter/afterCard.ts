/**
 * "Add a card, then carry on" for Declutter (owner, 2026-10-19: Buy now and
 * Make an offer always show; with no saved card, tapping one saves a card and
 * comes BACK to that same action).
 *
 * On the web, saving a card leaves the app for Stripe's page, which returns to
 * /declutter?card=saved (supabase/functions/declutter-card success_url), so the
 * item and the action are remembered in this tab's sessionStorage before
 * leaving and picked up on the way back. The action rides back to the item in
 * the router's history state, never the address: a link someone sends can't
 * open a Buy confirm by itself. In the app's in-app browser the page never
 * unloads and OfferPanel resumes from its own state instead.
 *
 * DA-11: an offer asks for the card at Send, so the amount already typed rides
 * along the same way and is back in the box (cancelled too; nothing is sent).
 *
 * Storage can be missing or refuse (private mode): then the member simply
 * lands on Declutter with the card saved and taps again. Nothing here moves
 * money; the server checks every buy and offer as before.
 */
export type AfterCardAction = "buy" | "offer";
/**
 * FTU-0769 (fix queue 1203): a bundle ask ("Want several?") also asks for a card first, and comes back to the ask.
 * It is remembered like Buy and Offer but rides back under its own state key (afterBundle / bundleCancelled), so the
 * offer panel never sees it as one of its actions.
 */
/**
 * DEC-077 (Declutter deep audit 12-03): Accept on a seller's offer or counter in Buying also needs a card
 * (declutter_respond_offer raises card_required). It remembers the offer and comes back to that offer's card on Buying
 * (/declutter?tab=buying&offer=<id>), which opens Accept again once the card is saved.
 */
export type RememberedAction = AfterCardAction | "bundle" | "answer";

const KEY = "declutter.afterCard";
/** Long enough to fill in a card on Stripe's page; a stale intent is dropped. */
export const AFTER_CARD_TTL_MS = 30 * 60_000;
/** What an offer box can hold (dollarsInputToCents has the last word); anything else is not ours and is dropped. */
const OFFER_AMOUNT = /^[0-9$., ]{1,12}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** FTU-0769: at most this many picked bundle items are remembered (a bundle holds far fewer; more is not ours). */
const MAX_BUNDLE_IDS = 20;

/** The picked bundle item ids, each a UUID, or null when there are none or any is malformed. */
function cleanBundleIds(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_BUNDLE_IDS) return null;
  return v.every((id) => typeof id === "string" && UUID.test(id)) ? (v as string[]) : null;
}

export function isAfterCardAction(v: unknown): v is AfterCardAction {
  return v === "buy" || v === "offer";
}

export function rememberAfterCard(itemId: string, action: RememberedAction, now = Date.now(), offerAmount?: string, bundleIds?: string[], offerId?: string): void {
  // FTU-0769: a bundle ask also remembers the items ticked, so the ask comes back as the buyer left it.
  const ids = action === "bundle" ? cleanBundleIds(bundleIds) : null;
  // DEC-077: an answer remembers which offer to come back to; without a well-formed id there is nothing to resume.
  if (action === "answer" && !(typeof offerId === "string" && UUID.test(offerId))) return;
  const answer = action === "answer" ? { offerId } : {};
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ itemId, action, at: now, ...(offerAmount ? { offerAmount } : {}), ...(ids ? { bundleIds: ids } : {}), ...answer }));
  } catch {
    // Storage unavailable (private mode): the member lands on Declutter and taps again.
  }
}

function cleanOfferAmount(v: unknown): string | null {
  return typeof v === "string" && OFFER_AMOUNT.test(v) ? v : null;
}

/** The remembered item and action, once (it is cleared), or null when none, stale or malformed. */
export function takeAfterCard(now = Date.now()): { itemId: string; action: RememberedAction; offerAmount?: string; bundleIds?: string[]; offerId?: string } | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage unavailable: nothing was remembered, so there is nothing to resume.
    return null;
  }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { itemId?: unknown; action?: unknown; at?: unknown; offerAmount?: unknown; bundleIds?: unknown; offerId?: unknown };
    if (typeof v.itemId !== "string" || !UUID.test(v.itemId) || !(isAfterCardAction(v.action) || v.action === "bundle" || v.action === "answer")) return null;
    if (v.action === "answer" && !(typeof v.offerId === "string" && UUID.test(v.offerId))) return null;
    if (typeof v.at !== "number" || now - v.at > AFTER_CARD_TTL_MS || now < v.at) return null;
    const offerAmount = cleanOfferAmount(v.offerAmount);
    const bundleIds = v.action === "bundle" ? cleanBundleIds(v.bundleIds) : null;
    return { itemId: v.itemId, action: v.action, ...(offerAmount ? { offerAmount } : {}), ...(bundleIds ? { bundleIds } : {}), ...(v.action === "answer" ? { offerId: v.offerId as string } : {}) };
  } catch {
    // Not our JSON (another writer, or truncated): resume nothing.
    return null;
  }
}

/** Where /declutter?card=saved (or =cancelled) sends a member who left an item to save a card. */
export function afterCardPath(itemId: string, next?: { action: RememberedAction; offerId?: string }): string {
  // DEC-077: an answer goes back to the offer's own card on Buying, not to the item page (whose box only links back).
  if (next?.action === "answer" && next.offerId && UUID.test(next.offerId)) return `/declutter?tab=buying&offer=${encodeURIComponent(next.offerId)}`;
  return `/declutter/item/${encodeURIComponent(itemId)}`;
}

/** The router state that carries the action and the typed amount back to the item (read once by OfferPanel). */
export type AfterCardState = {
  afterCard?: AfterCardAction; cardCancelled?: AfterCardAction; offerAmount?: string;
  afterBundle?: "saved" | "cancelled"; afterBundleIds?: string[];
  /** DEC-077: back from the card page to an offer's Accept on Buying. */
  afterAnswer?: "saved" | "cancelled";
};

/** Which state a return from Stripe's card page brings: the action only when the card was saved. */
export function afterCardReturnState(saved: boolean, next: { action: RememberedAction; offerAmount?: string; bundleIds?: string[] }): AfterCardState | null {
  // DEC-077: the offer's card on Buying opens Accept again when the card saved, or its card step when it did not.
  if (next.action === "answer") return { afterAnswer: saved ? "saved" : "cancelled" };
  // FTU-0769: the bundle ask opens again on the item, saying whether the card saved, with the same items ticked.
  if (next.action === "bundle") {
    const ids = cleanBundleIds(next.bundleIds);
    return { afterBundle: saved ? "saved" : "cancelled", ...(ids ? { afterBundleIds: ids } : {}) };
  }
  const amount = next.offerAmount ? { offerAmount: next.offerAmount } : {};
  if (saved) return { afterCard: next.action, ...amount };
  // NIGHT-BUYING0-7: cancelled, the item opens the card step again for the same action, saying no card was saved.
  return { cardCancelled: next.action, ...amount };
}

export function cardCancelledFromState(state: unknown): AfterCardAction | null {
  const a = typeof state === "object" && state !== null ? (state as { cardCancelled?: unknown }).cardCancelled : null;
  return isAfterCardAction(a) ? a : null;
}

export function afterCardFromState(state: unknown): AfterCardAction | null {
  const a = typeof state === "object" && state !== null ? (state as { afterCard?: unknown }).afterCard : null;
  return isAfterCardAction(a) ? a : null;
}

export function offerAmountFromState(state: unknown): string | null {
  return cleanOfferAmount(typeof state === "object" && state !== null ? (state as { offerAmount?: unknown }).offerAmount : null);
}

/** FTU-0769: back from Stripe's card page to a bundle ask: "saved", "cancelled", or null when this is no such return. */
export function bundleReturnFromState(state: unknown): "saved" | "cancelled" | null {
  const a = typeof state === "object" && state !== null ? (state as { afterBundle?: unknown }).afterBundle : null;
  return a === "saved" || a === "cancelled" ? a : null;
}

/** FTU-0769: the bundle items the buyer had ticked before the card page, or null. */
export function bundleIdsFromState(state: unknown): string[] | null {
  return cleanBundleIds(typeof state === "object" && state !== null ? (state as { afterBundleIds?: unknown }).afterBundleIds : null);
}

/** DEC-077: back from Stripe's card page to an offer's Accept: "saved", "cancelled", or null when this is no such return. */
export function answerReturnFromState(state: unknown): "saved" | "cancelled" | null {
  const a = typeof state === "object" && state !== null ? (state as { afterAnswer?: unknown }).afterAnswer : null;
  return a === "saved" || a === "cancelled" ? a : null;
}
