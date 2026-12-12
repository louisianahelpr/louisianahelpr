/**
 * DEC-100: words for a SELLER whose answer (accept an offer or a trade) was refused. The RPC's one error table is
 * written to the buyer ("Someone else got this item first", "Save a card first"), so the seller's cards say what
 * happened to them instead. Any other code keeps the shared words.
 */
import { declutterErrorMessage } from "./errors";
import { t } from "@/lib/i18n/language";
// The three dsl.err words live in enDeclSellTabs (already on the Buying/Selling first screen); enDeclSell is the whole
// sell flow's table and kept the Buying tab 14 KB heavier (critical-path budget, 12-12).
import "@/lib/i18n/enDeclSellTabs";

const SELLER_CODES: Record<string, string> = {
  item_not_available: "dsl.err.itemNotAvailable",
  card_required: "dsl.err.buyerNoCard",
  offered_item_not_available: "dsl.err.offeredGone",
};

export function sellerErrorMessage(err: unknown): string {
  const code = String((err as { message?: unknown } | null)?.message ?? "").trim();
  const key = SELLER_CODES[code];
  return key ? t(key as Parameters<typeof t>[0]) : declutterErrorMessage(err);
}
