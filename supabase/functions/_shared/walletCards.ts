import type Stripe from "https://esm.sh/stripe@18.5.0";

/**
 * JOB-108: the member's saved cards. One wallet (owner 2026-10-18: ONE WALLET CARD EVERYWHERE): the cards attached to
 * the member's one stored Stripe customer, and the DEFAULT among them, which is the card automatic charges use.
 *
 * chooseWalletCard is a member's own choice (Settings > Payment methods: "Use for automatic payments", or a card they
 * just added there). It
 *   1. makes the card the wallet's default and stamps `wallet_chosen_at` on the customer, so a later delivery of an
 *      older save never undoes it (_walletDefaultCard.ts) and repeat visits move to it (charge-recurring-visits);
 *   2. moves the member's waiting card holds to it: a hold not placed yet, and one placed that renews later;
 *   3. moves their Declutter card row to it, when they have one.
 * Nothing is charged and no hold is placed or released here.
 */

/** Customer metadata: the epoch second the member last chose a card themselves. */
export const WALLET_CHOSEN_AT = "wallet_chosen_at";

/** A hold this close to its renewal or its placing is left to card-hold-sweep, which may be reading it right now. */
const HOLD_IN_MOTION_MS = 13 * 3_600_000;
const PLACE_IN_MOTION_MS = 5 * 60_000;

/** Hold states that will still use the saved card. */
export const HOLDS_USING_A_CARD = ["scheduled", "authorized", "capturing"] as const;

// deno-lint-ignore no-explicit-any
type Db = { from: (table: string) => any };

/** When the member last chose a card themselves, in epoch seconds; 0 when they never have. */
export function walletChosenAt(customer: { metadata?: Record<string, string> | null } | null | undefined): number {
  const n = Number(customer?.metadata?.[WALLET_CHOSEN_AT] ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** The customer a card is attached to, or null. */
export function cardOwner(card: Stripe.PaymentMethod | null | undefined): string | null {
  if (!card) return null;
  return typeof card.customer === "string" ? card.customer : card.customer?.id ?? null;
}

export async function chooseWalletCard(
  db: Db,
  stripe: Stripe,
  facts: { member: string; mode: "live" | "test"; customer: string; card: Stripe.PaymentMethod; chosenAt: number; now: number },
): Promise<void> {
  const { member, mode, customer, card, chosenAt, now } = facts;
  if (card.type !== "card" || cardOwner(card) !== customer) {
    throw new Error("the chosen card is not one of this account's saved cards");
  }
  await stripe.customers.update(customer, {
    invoice_settings: { default_payment_method: card.id },
    metadata: { [WALLET_CHOSEN_AT]: String(chosenAt) },
  });

  // Holds not placed yet: the sweep places each one on this card when its day comes.
  const waiting = await db.from("job_card_holds").update({ payment_method_id: card.id })
    .eq("stripe_customer_id", customer).eq("state", "scheduled")
    .gt("place_at", new Date(now + PLACE_IN_MOTION_MS).toISOString());
  if (waiting.error) throw new Error(`waiting holds not moved: ${waiting.error.message}`);
  // Holds in place stay on the card they are on; only the renewal (12 h before a hold runs out) uses this one.
  const renewing = await db.from("job_card_holds").update({ payment_method_id: card.id })
    .eq("stripe_customer_id", customer).eq("state", "authorized")
    .gt("capture_before", new Date(now + HOLD_IN_MOTION_MS).toISOString());
  if (renewing.error) throw new Error(`renewing holds not moved: ${renewing.error.message}`);

  const buyer = await db.from("declutter_buyer_cards")
    .update({ payment_method_id: card.id, brand: card.card?.brand ?? null, last4: card.card?.last4 ?? null })
    .eq("user_id", member).eq("stripe_customer_id", customer).eq("card_mode", mode);
  if (buyer.error) throw new Error(`Declutter card not moved: ${buyer.error.message}`);
}
