/**
 * Shipping (Q2259, docs/specs/shipping-draft.md section 6): the boxes a small listing can ship in. They match
 * ship-rates' PARCEL_PRESETS (supabase/functions/_shared/easypostRates.ts) and the declutter_items CHECK.
 */
export type ShipPreset = "envelope" | "small_box" | "medium_box" | "large_box";
export interface ShipOptions { preset: ShipPreset | null }
/** The box words are in the member's language by key (lp.sh.p.<key> in enListingParts / esListingParts, F260q). */
export const SHIP_PRESETS: ReadonlyArray<{ key: ShipPreset }> = [
  { key: "envelope" },
  { key: "small_box" },
  { key: "medium_box" },
  { key: "large_box" },
];
/** Section 8: listings in these categories are pickup only (v1 ships nothing with a lithium battery). */
export const SHIP_PICKUP_ONLY_CATEGORIES: ReadonlySet<string> = new Set(["electronics", "appliances"]);

const ORDER: readonly ShipPreset[] = ["envelope", "small_box", "medium_box", "large_box"];
const isPreset = (v: unknown): v is ShipPreset => typeof v === "string" && (ORDER as readonly string[]).includes(v);

/**
 * VD-4 (owner 12-11): the box to preselect, from the photo draft's box and piece count. Only a small (carry-in-a-car)
 * listing outside the pickup-only categories ships; 4 or more pieces go up one size so a set never gets a short label.
 * null = suggest nothing (the seller picks, as before).
 */
export function suggestShipBox(d: { shipBox?: unknown; pieces?: unknown; deliverySize?: unknown; category?: unknown }): ShipPreset | null {
  if (d.deliverySize !== "small" || (typeof d.category === "string" && SHIP_PICKUP_ONLY_CATEGORIES.has(d.category))) return null;
  if (!isPreset(d.shipBox)) return null;
  const at = ORDER.indexOf(d.shipBox);
  const pieces = typeof d.pieces === "number" ? d.pieces : 1;
  return ORDER[Math.min(ORDER.length - 1, pieces >= 4 ? at + 1 : at)];
}

/** The draft's box guess rides from the sell form to the posted listing's Ship it row on this device. */
const GUESS_KEY = (id: string) => `lh.declShipGuess.${id}`;
export const PENDING_GUESS = "pending";
export function rememberShipGuess(id: string, preset: ShipPreset | null): void {
  try {
    if (preset) localStorage.setItem(GUESS_KEY(id), preset);
    else localStorage.removeItem(GUESS_KEY(id));
  } catch {
    // Storage off (private mode): no guess is shown, the seller picks the box as before.
  }
}
export function shipGuessFor(id: string): ShipPreset | null {
  try {
    const v = localStorage.getItem(GUESS_KEY(id));
    return isPreset(v) ? v : null;
  } catch {
    // Storage unavailable (private mode): there is no guess, so the seller picks the box as before.
    return null;
  }
}
/** At Post: the form's pending guess becomes the new listing's. */
export function moveShipGuess(toId: string): void {
  rememberShipGuess(toId, shipGuessFor(PENDING_GUESS));
  rememberShipGuess(PENDING_GUESS, null);
}
