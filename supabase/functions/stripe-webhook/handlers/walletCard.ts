import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { storedStripeCustomer } from "../../_shared/stripeCustomer.ts";
import { cardOwner, chooseWalletCard, walletChosenAt } from "../../_shared/walletCards.ts";

/** JOB-108: True for the card page Settings > Payment methods opens (wallet-cards, action "add"). */
export function isWalletCardSession(session: { mode?: unknown; metadata?: unknown } | null | undefined): boolean {
  return session?.mode === "setup" && (session.metadata as Record<string, unknown> | null | undefined)?.kind === "wallet_card";
}

/**
 * The member saved a card in Settings: it becomes their card for automatic payments (chooseWalletCard), waiting holds
 * included. Throws when anything is not recorded, so Stripe delivers it again; every step is safe to repeat.
 * A late delivery never undoes a card the member picked after this one was saved.
 */
export async function saveWalletCard(
  event: Stripe.Event,
  session: Stripe.Checkout.Session,
  { stripe, supabase, logStep }: WebhookContext,
): Promise<void> {
  const member = (session.metadata as Record<string, string> | null)?.user_id;
  if (!member || session.client_reference_id !== member) {
    logStep("Wallet card session ignored (shape)", { id: session.id });
    return;
  }
  const setupIntentId = typeof session.setup_intent === "string" ? session.setup_intent : session.setup_intent?.id;
  if (!setupIntentId) throw new Error(`wallet card session ${session.id} has no setup_intent`);
  const si = await stripe.setupIntents.retrieve(setupIntentId, { expand: ["payment_method"] });
  if (si.status !== "succeeded") {
    logStep("Wallet card setup not succeeded", { id: si.id, status: si.status });
    return;
  }
  const mode = event.livemode === true ? "live" : "test";
  const stored = await storedStripeCustomer(supabase, member, mode);
  const card = si.payment_method && typeof si.payment_method === "object" ? si.payment_method : null;
  if (!stored || !card || card.type !== "card" || cardOwner(card) !== stored) {
    // Removed again before this delivery, or not on this member's wallet: nothing to choose.
    logStep("Wallet card ignored: not on the member's wallet customer", { id: session.id });
    return;
  }
  const current = await stripe.customers.retrieve(stored);
  const savedAt = card.created ?? event.created ?? 0;
  if (walletChosenAt(current as Stripe.Customer) > savedAt) {
    logStep("Wallet card kept as saved only: the member chose another card since", { id: session.id });
    return;
  }
  await chooseWalletCard(supabase, stripe, { member, mode, customer: stored, card, chosenAt: savedAt, now: Date.now() });
  logStep("Wallet card saved and chosen", { user: member });
}
