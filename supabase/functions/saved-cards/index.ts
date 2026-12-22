/**
 * saved-cards (audit V-322): Settings > Payment methods lists the member's own saved cards and lets them remove one.
 *
 * body { action: "list" }                      -> { cards: [{ id, brand, last4, exp_month, exp_year }] }
 * body { action: "remove", card_id: "pm_..." } -> { removed: true }, or 409 { error: "card_in_use" }
 *
 * Only ever the caller's own wallet: the customer is the one stored for the VERIFIED user in their own Stripe mode
 * (storedStripeCustomer), never found by email and never taken from the request. A card id is acted on only after
 * Stripe says it sits on that customer. No wallet, or a wallet Stripe no longer has, is an empty list.
 *
 * A card something still has to charge is refused, so removing one can never make a paid-for job, order or membership
 * fail later: an open card hold (job_card_holds), the unpaid half of a custom order (shop_orders), a repeating job
 * that has not ended (its checkout payment names the card charge-recurring-visits uses), and a live subscription.
 * Every one of those reads fails CLOSED: an unknown answer removes nothing.
 */
import { serve } from "../_shared/buildStamp.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { isMissingCustomerError, storedStripeCustomer, StripeCustomerUnavailable } from "../_shared/stripeCustomer.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const CARD_ID_RE = /^(pm|card)_[A-Za-z0-9]+$/;
const OPEN_HOLD_STATES = ["authorized", "scheduled", "capturing", "needs_action", "failed"];
const LIVE_SUBSCRIPTION = new Set(["active", "trialing", "past_due", "unpaid", "incomplete", "paused"]);
/** Repeating jobs read per member; past this the answer is unknown, so nothing is removed. */
const MAX_SERIES = 50;

// deno-lint-ignore no-explicit-any
type Db = any;
const idOf = (v: unknown): string | null =>
  typeof v === "string" ? v : typeof (v as { id?: unknown } | null)?.id === "string" ? (v as { id: string }).id : null;

/** Is this card what something unfinished will be charged to? A read that fails THROWS (nothing is removed). */
async function cardInUse(admin: Db, stripe: Stripe, userId: string, customerId: string, cardId: string): Promise<boolean> {
  const holds = await admin.from("job_card_holds").select("job_id")
    .eq("payment_method_id", cardId).in("state", OPEN_HOLD_STATES).limit(1);
  if (holds.error) throw new Error(`job_card_holds read failed: ${holds.error.message}`);
  if ((holds.data ?? []).length > 0) return true;

  const orders = await admin.from("shop_orders").select("id")
    .eq("balance_payment_method_id", cardId).eq("status", "accepted").is("balance_payment_intent_id", null).limit(1);
  if (orders.error) throw new Error(`shop_orders read failed: ${orders.error.message}`);
  if ((orders.data ?? []).length > 0) return true;

  const series = await admin.from("jobs").select("id, stripe_payment_intent_id")
    .eq("customer_id", userId).not("recurrence_days", "is", null).is("parent_job_id", null).is("series_ended_on", null)
    .neq("status", "cancelled").not("stripe_payment_intent_id", "is", null).limit(MAX_SERIES);
  if (series.error) throw new Error(`jobs read failed: ${series.error.message}`);
  const rows = (series.data ?? []) as Array<{ stripe_payment_intent_id: string }>;
  if (rows.length >= MAX_SERIES) throw new Error(`more than ${MAX_SERIES} repeating jobs: not every card could be checked`);
  for (const row of rows) {
    try {
      const pi = await stripe.paymentIntents.retrieve(row.stripe_payment_intent_id);
      if (idOf(pi.payment_method) === cardId) return true;
    } catch (e) {
      // "No such payment" is an answer: that series has no card to charge. Anything else is unknown.
      if ((e as { code?: unknown } | null)?.code !== "resource_missing") throw e;
    }
  }

  const subs = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
  const liveSubs = subs.data.filter((s) => LIVE_SUBSCRIPTION.has(s.status));
  if (liveSubs.some((s) => idOf(s.default_payment_method) === cardId)) return true;
  // A subscription with no card of its own bills the customer's default card.
  if (liveSubs.some((s) => !s.default_payment_method)) {
    const customer = await stripe.customers.retrieve(customerId);
    if (!customer.deleted && idOf(customer.invoice_settings?.default_payment_method) === cardId) return true;
  }
  return false;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const rl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 20, keyPrefix: "saved-cards" });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return json({ error: "not_authenticated" }, 401);
  const anon = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData, error: authError } = await anon.auth.getUser(authHeader.replace("Bearer ", ""));
  const user = authData?.user;
  if (authError || !user) return json({ error: "not_authenticated" }, 401);
  const unconfirmed = refuseUnconfirmedEmail(user, corsHeaders);
  if (unconfirmed) return unconfirmed;

  const body = (await req.json().catch(() => ({}))) as { action?: unknown; card_id?: unknown };
  if (body.action !== "list" && body.action !== "remove") return json({ error: "bad_request" }, 400);
  const cardId = typeof body.card_id === "string" ? body.card_id : "";
  if (body.action === "remove" && !CARD_ID_RE.test(cardId)) return json({ error: "bad_request" }, 400);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
  );

  try {
    const mode = await stripeModeForParties(admin, [user.id]);
    const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });
    const customerId = await storedStripeCustomer(admin, user.id, mode);

    if (body.action === "list") {
      if (!customerId) return json({ cards: [] });
      try {
        const { data } = await stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 100 });
        return json({
          cards: data.map((pm) => ({
            id: pm.id,
            brand: pm.card?.brand ?? "card",
            last4: pm.card?.last4 ?? "",
            exp_month: pm.card?.exp_month ?? null,
            exp_year: pm.card?.exp_year ?? null,
          })),
        });
      } catch (err) {
        if (isMissingCustomerError(err, customerId)) return json({ cards: [] });
        throw err;
      }
    }

    if (!customerId) return json({ error: "card_not_found" }, 404);
    let owner: string | null;
    try {
      owner = idOf((await stripe.paymentMethods.retrieve(cardId)).customer);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code !== "resource_missing") throw err;
      owner = null;
    }
    // Somebody else's card and a card that is already gone read the same: nothing here says which.
    if (owner !== customerId) return json({ error: "card_not_found" }, 404);
    if (await cardInUse(admin, stripe, user.id, customerId, cardId)) return json({ error: "card_in_use" }, 409);

    // Declutter's copy goes FIRST: if Stripe then fails, the card is still listed here and the tap can be repeated.
    // The other way round would leave Declutter offering a card that can never be charged.
    const { error: clearError } = await admin.from("declutter_buyer_cards").delete()
      .eq("user_id", user.id).eq("payment_method_id", cardId);
    if (clearError) throw new Error(`declutter_buyer_cards delete failed: ${clearError.message}`);
    // Stripe clears the customer's default card itself when that card is detached; automatic tips then ask by hand.
    await stripe.paymentMethods.detach(cardId);
    return json({ removed: true });
  } catch (error) {
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    const status = error instanceof StripeCustomerUnavailable ? 503 : 500;
    console.error("[saved-cards] error:", error instanceof Error ? error.message : error);
    return json({ error: "cards_unavailable" }, status);
  }
});
