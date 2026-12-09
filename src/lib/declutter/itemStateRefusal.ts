/**
 * DEC-062 (fix queue 1203, Q4-44): a buy or offer refused because the item changed under the buyer (gone, taken, new
 * price). DeclutterOfferPanel then reads the item again, so the page stops offering what is no longer there.
 *
 * Its own file, not orderFreshness.ts: queryClient.ts imports orderFreshness at boot, so anything there rides the
 * boot chunk (app-shared) on every page, and only the offer panel needs this (Q178 critical-path budget).
 */
const ITEM_STATE_REFUSALS: ReadonlySet<string> = new Set(["item_not_found", "item_not_available", "price_changed"]);

export function refusedForItemState(err: unknown): boolean {
  const e = err as { designedCode?: unknown; message?: unknown } | null | undefined;
  const code = typeof e?.designedCode === "string" && e.designedCode ? e.designedCode : typeof e?.message === "string" ? e.message.trim() : "";
  return ITEM_STATE_REFUSALS.has(code);
}
