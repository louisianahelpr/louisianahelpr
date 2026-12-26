/**
 * wallet-cards: Settings > Payment methods (JOB-108). The member's own saved cards on their one Stripe customer.
 *
 * Actions (body.action):
 *   list     the cards on file: brand, last4, expiry, which one automatic charges use, and whether a job is waiting on it
 *   default  use this card for automatic payments (chooseWalletCard: also moves waiting card holds to it)
 *   remove   take a card off the account; refused with a plain reason while something is still going to use it
 *   add      Stripe's own card-saving page (Checkout, mode=setup). stripe-webhook (handlers/walletCard.ts) then makes
 *            the new card the default the same way
 *
 * Nothing is ever charged here, and no card number passes through us. A card id from the app is only ever acted on
 * after Stripe says it is attached to the CALLER's own stored customer.
 *
 * Gates: signed in, confirmed email, per-IP rate limit. Stripe mode as in declutter-card (stripeModeForParties).
 */
import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { buildRedirectUrl, isNativeRequest } from "../_shared/appUrl.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { isMissingCustomerError, storedStripeCustomer, withWalletCustomer, StripeCustomerUnavailable } from "../_shared/stripeCustomer.ts";
import { cardOwner, chooseWalletCard, HOLDS_USING_A_CARD, walletChosenAt } from "../_shared/walletCards.ts";
import { louisianaToday } from "../_shared/louisianaDate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const PM_ID_RE = /^(pm|card)_[A-Za-z0-9_]+$/;
const TRY_AGAIN = "We couldn't reach your saved cards just now. Please try again.";
const LIVE_SUBSCRIPTION = new Set(["active", "trialing", "past_due", "unpaid", "incomplete", "paused"]);

/** How far back a repeating job can still have visits to pay for (a year of weeks, as charge-recurring-visits reads). */
const SERIES_LOOKBACK_DAYS = 371;

type WalletCustomer = { defaultId: string | null; chosenAt: number };

/** The member's customer, or null when Stripe no longer has it (then there are no cards to show). */
async function readCustomer(stripe: Stripe, customerId: string): Promise<WalletCustomer | null> {
  let customer: Stripe.Customer | Stripe.DeletedCustomer;
  try {
    customer = await stripe.customers.retrieve(customerId);
  } catch (err) {
    if (isMissingCustomerError(err, customerId)) return null;
    throw err;
  }
  if ((customer as Stripe.DeletedCustomer).deleted) return null;
  const def = (customer as Stripe.Customer).invoice_settings?.default_payment_method;
  return { defaultId: typeof def === "string" ? def : def?.id ?? null, chosenAt: walletChosenAt(customer as Stripe.Customer) };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const rl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 20, keyPrefix: "wallet-cards" });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return json({ error: "not_authenticated" }, 401);
  const anon = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData, error: authError } = await getUserTwoStep(anon, authHeader);
  const user = authData?.user;
  if (authError || !user) return json({ error: "not_authenticated" }, 401);
  const unconfirmed = refuseUnconfirmedEmail(user, corsHeaders);
  if (unconfirmed) return unconfirmed;

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
  );

  try {
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === "string" ? body.action : "list";
    const mode = await stripeModeForParties(admin, [user.id]);
    const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });

    if (action === "add") {
      const native = isNativeRequest(body);
      const session = await withWalletCustomer(admin, stripe, user, mode, (customerId) => stripe.checkout.sessions.create({
        mode: "setup",
        currency: "usd",
        customer: customerId,
        payment_method_types: ["card"],
        wallet_options: { link: { display: "never" } },
        client_reference_id: user.id,
        metadata: { kind: "wallet_card", user_id: user.id },
        setup_intent_data: { metadata: { kind: "wallet_card", user_id: user.id } },
        custom_text: { submit: { message: "Nothing is charged now. This becomes the card we use for upcoming card holds, repeat visits and automatic tips you've turned on. You can change or remove it any time in Settings." } },
        success_url: buildRedirectUrl("/profile?tab=settings&cards=added", native),
        cancel_url: buildRedirectUrl("/profile?tab=settings&cards=1", native),
      }), { adoptTagged: true });
      if (!session.url) return json({ error: "We couldn't open the card page just now. Please try again." }, 502);
      return json({ url: session.url });
    }

    const customerId = await storedStripeCustomer(admin, user.id, mode);
    const customer = customerId ? await readCustomer(stripe, customerId) : null;

    if (action === "list") {
      if (!customerId || !customer) return json({ cards: [] });
      const [methods, holds] = await Promise.all([
        stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 100 }),
        admin.from("job_card_holds").select("payment_method_id").eq("stripe_customer_id", customerId).in("state", [...HOLDS_USING_A_CARD]),
      ]);
      if (holds.error) throw new Error(`card holds read failed: ${holds.error.message}`);
      const held = new Set((holds.data ?? []).map((h: { payment_method_id: string | null }) => h.payment_method_id));
      const cards = methods.data.map((pm) => ({
        id: pm.id,
        brand: pm.card?.brand ?? null,
        last4: pm.card?.last4 ?? null,
        exp_month: pm.card?.exp_month ?? null,
        exp_year: pm.card?.exp_year ?? null,
        is_default: pm.id === customer.defaultId,
        in_use: held.has(pm.id),
      }));
      cards.sort((a, b) => Number(b.is_default) - Number(a.is_default));
      return json({ cards });
    }

    if (action !== "default" && action !== "remove") return json({ error: "unknown_action" }, 400);

    const id = typeof body?.payment_method === "string" ? body.payment_method : "";
    const gone = () => json({ error: "That card isn't on your account anymore." }, 404);
    if (!PM_ID_RE.test(id) || !customerId || !customer) return gone();
    let card: Stripe.PaymentMethod;
    try {
      card = await stripe.paymentMethods.retrieve(id);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code === "resource_missing") return gone();
      throw err;
    }
    // The one check that keeps a caller to their OWN cards.
    if (card.type !== "card" || cardOwner(card) !== customerId) return gone();

    if (action === "default") {
      const now = Date.now();
      await chooseWalletCard(admin, stripe, { member: user.id, mode, customer: customerId, card, chosenAt: Math.floor(now / 1000), now });
      return json({ ok: true });
    }

    // ── remove ──
    const holds = await admin.from("job_card_holds").select("job_id").eq("stripe_customer_id", customerId)
      .eq("payment_method_id", id).in("state", [...HOLDS_USING_A_CARD]).limit(1);
    if (holds.error) throw new Error(`card holds read failed: ${holds.error.message}`);
    if ((holds.data ?? []).length > 0) {
      return json({ error: "A job you posted is using this card. Use another card for automatic payments first, or wait until that job is done, then remove this one." }, 409);
    }
    const owed = await admin.from("shop_orders").select("id").eq("buyer_id", user.id)
      .eq("balance_payment_method_id", id).in("status", ["held", "accepted"]).is("balance_captured_at", null).limit(1);
    if (owed.error) throw new Error(`shop orders read failed: ${owed.error.message}`);
    if ((owed.data ?? []).length > 0) {
      return json({ error: "A shop order still has a balance due on this card. You can remove it once that order is paid." }, 409);
    }
    // A repeating job's later visits charge the card it was first paid with, or the default the member chose after that
    // (charge-recurring-visits seriesCard): the same choice is made here. A read that fails refuses the removal.
    const series = await admin.from("jobs").select("id, stripe_payment_intent_id")
      .eq("customer_id", user.id).not("recurrence_days", "is", null).is("parent_job_id", null)
      .is("series_ended_on", null).neq("status", "cancelled")
      .gte("date_needed", louisianaToday(new Date(Date.now() - SERIES_LOOKBACK_DAYS * 86_400_000)))
      .not("stripe_payment_intent_id", "is", null).limit(200);
    if (series.error) throw new Error(`repeating jobs read failed: ${series.error.message}`);
    for (const row of (series.data ?? []) as Array<{ stripe_payment_intent_id: string }>) {
      let pi: Stripe.PaymentIntent;
      try {
        pi = await stripe.paymentIntents.retrieve(row.stripe_payment_intent_id);
      } catch (err) {
        // Stripe has no such payment in this member's mode, so no later visit can charge the card it was paid with.
        if ((err as { code?: unknown } | null)?.code === "resource_missing") continue;
        throw err;
      }
      const paidWith = typeof pi.payment_method === "string" ? pi.payment_method : pi.payment_method?.id ?? null;
      const charges = customer.defaultId && customer.chosenAt > (pi.created ?? 0) ? customer.defaultId : paidWith;
      if (charges === id) {
        return json({ error: "This card pays for a repeating job. Use another card for automatic payments first, or end the repeating job, then remove this one." }, 409);
      }
    }
    const isDefault = customer.defaultId === id;
    const subs = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
    const paysMembership = subs.data.some((s) => {
      if (!LIVE_SUBSCRIPTION.has(s.status)) return false;
      const pays = typeof s.default_payment_method === "string" ? s.default_payment_method : s.default_payment_method?.id ?? null;
      return pays ? pays === id : isDefault;
    });
    if (paysMembership) {
      return json({ error: "Your membership is paid with this card. Change the card on your membership first, then remove this one." }, 409);
    }
    if (isDefault) {
      const others = await stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 2 });
      if (others.data.some((pm) => pm.id !== id)) {
        return json({ error: "This card is used for automatic payments. Pick another card for those first, then remove this one." }, 409);
      }
    }
    // Our own copy goes first: a row naming a card Stripe no longer has would fail the member's next Declutter offer.
    const { error: rowErr } = await admin.from("declutter_buyer_cards").delete()
      .eq("user_id", user.id).eq("stripe_customer_id", customerId).eq("payment_method_id", id);
    if (rowErr) throw new Error(`Declutter card row not removed: ${rowErr.message}`);
    await stripe.paymentMethods.detach(id);
    return json({ ok: true });
  } catch (error) {
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    if (error instanceof StripeCustomerUnavailable) {
      console.error(`[wallet-cards] ${error.message}`);
      return json({ error: TRY_AGAIN }, 503);
    }
    console.error("[wallet-cards] error:", error);
    return json({ error: TRY_AGAIN }, 500);
  }
});
