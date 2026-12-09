import { formatName } from "@/lib/utils";
import { giftCardHandlingFeeCents } from "@/lib/posterFees";
// One "$12.50" formatter that lives in src/lib (libImportsNoPages: shared code never imports components at runtime).
import { formatCents } from "@/lib/shops/formatCents";
import { wordInLang } from "@/lib/i18n/inLang";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";

/**
 * FTU-0676 / FTU-1354 (first-time user audit 12-03, fix queue Q4-24): a gift card the member BOUGHT charged their card
 * (the face value plus the one-time handling fee), but Receipts and Spent read gift_cards only as the recipient, so a
 * member whose only purchase was a gift card was told "Nothing paid by card yet".
 *
 * A purchase is a sender's row (get_my_sent_gift_cards, the gift card page's own read) that came from a Stripe
 * checkout (stripe_session_id: unique per row, so a split leftover or a restored card, which carry none, is never
 * counted twice) and was paid (or paid and then refunded). A checkout closed unpaid charged nothing.
 *
 * The charge is the face value plus giftCardHandlingFeeCents(face), the same two figures create-gift-card-checkout
 * sends Stripe as unit_amount (chargeCents = amountCents + feeCents). Shown as one total only: members see no fee
 * figure (rule #20), and F380's itemized-fee exception is for Declutter receipts.
 * Measured 2026-12-07 on prod: every paid gift card (59) belongs to a seed account and predates the $1 cap
 * (2026-11-23), so no real member's receipt carries a charge figured under the older rule.
 */
export interface GiftPurchase {
  id: string;
  title: string;
  ms: number;
  /** What the card was charged: face value plus the handling fee. */
  chargedCents: number;
  refunded: boolean;
}

const PURCHASE_STATUSES: readonly string[] = ["paid", "refunded"];

type SentRow = Pick<GiftCardRow, "id" | "amount" | "payment_status" | "created_at" | "recipient_id" | "recipient_email" | "recipient_label" | "recipient"> & {
  stripe_session_id?: string | null;
};

/** The name the sender's own gift card list uses (CreditCard.tsx): "First L.", or the address the sender typed. */
function recipientName(r: SentRow): string {
  const yourRecipient = wordInLang("gc.yourRecipient", "your recipient");
  if (r.recipient_label) return r.recipient_label;
  if (r.recipient_id) return formatName(r.recipient?.full_name, "") || yourRecipient;
  return r.recipient_email ?? yourRecipient;
}

export function giftPurchases(rows: readonly SentRow[]): GiftPurchase[] {
  return rows
    .filter((r) => !!r.stripe_session_id && PURCHASE_STATUSES.includes(r.payment_status ?? ""))
    .map((r) => {
      const faceCents = Math.round((Number(r.amount) || 0) * 100);
      const amount = formatCents(faceCents);
      const who = recipientName(r);
      return {
        id: r.id,
        title: wordInLang("mny.gift.title", `${amount} gift card for ${who}`, { amount, who }),
        ms: Date.parse(r.created_at) || 0,
        chargedCents: faceCents + giftCardHandlingFeeCents(faceCents),
        refunded: r.payment_status === "refunded",
      };
    })
    .filter((p) => p.chargedCents > 0);
}
