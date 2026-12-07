import { wordInLang } from "@/lib/i18n/inLang";
/**
 * FTU-1702: the free-window line said only "No charge for your Helpr's time" while "Back to you" showed less than the
 * poster paid. When the server quoted a refund of a CAPTURED card charge, a small part of it does not come back
 * (Stripe's card cost, or a legacy job's service fee: posterCancelSplit.ts). The sentence names no fee and no figure
 * (owner 2026-10-25: no fee names or fee maths to members). A hold (released, nothing kept), a gift or an unquoted
 * refund gets nothing, so the line never says something that is not true for this job.
 */
const CARD_PART_NOT_REFUNDED = "A small part of a card payment can't be refunded.";

export function cardPartNotRefundedNote(
  quote: { charge_state?: "hold" | "captured" | null } | null | undefined,
  backToYouCents: number | null | undefined,
): string {
  return quote?.charge_state === "captured" && typeof backToYouCents === "number" && backToYouCents > 0
    ? ` ${wordInLang("jh.cancel.cardPartKept", CARD_PART_NOT_REFUNDED)}`
    : "";
}
