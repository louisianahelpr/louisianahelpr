/**
 * saved-cards: the cards Stripe keeps on the signed-in member's own Stripe customer, and removing one
 * (FTU-1716: Settings could only say "message us from Help").
 *
 * POST { action: "list" }                       -> { cards: [{ id, brand, last4, exp_month, exp_year }] }
 * POST { action: "remove", payment_method_id }  -> { removed: true }
 *
 * Nothing is charged, refunded or created here: a member with no stored Stripe customer simply has no cards, and
 * the customer is never looked up by email. The Stripe mode follows the caller (stripeModeForParties).
 *
 * Removing is refused (409, a plain sentence) while the card is still promised to something the member agreed to
 * pay: a job's card hold, the rest of a shop order, a repeating job's later visits, or a membership. A read that
 * fails refuses too: detaching a card cannot be undone, so "we could not check" is never treated as "free to go".
 */
import { serve } from "../_shared/buildStamp.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { louisianaToday } from "../_shared/louisianaDate.ts";
import { isMissingCustomerError, storedStripeCustomer } from "../_shared/stripeCustomer.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const PM_RE = /^pm_[A-Za-z0-9_]+$/;
/** Hold states that may still take the card. 'captured' and 'released' are finished. */
const OPEN_HOLD_STATES = ["authorized", "scheduled", "capturing", "needs_action", "failed"];
/** Shop orders whose second half can still be taken. */
const OPEN_ORDER_STATES = ["awaiting_hold", "held", "accepted", "handed_over"];
/** How far back a repeating job can still have visits to pay for (a year of weeks, as charge-recurring-visits reads). */
const SERIES_LOOKBACK_DAYS = 371;

type CardUse = "job" | "shop_order" | "series" | "membership";

const idOf = (v: unknown): string | null =>
  typeof v === "string" ? v : typeof (v as { id?: unknown } | null)?.id === "string" ? (v as { id: string }).id : null;

/** What still needs this card, or null. Throws when any of it could not be read. */
// deno-lint-ignore no-explicit-any
async function cardStillNeeded(admin: any, stripe: Stripe, userId: string, customerId: string, pm: string): Promise<CardUse | null> {
  const holds = await admin.from("job_card_holds").select("job_id")
    .eq("payment_method_id", pm).in("state", OPEN_HOLD_STATES).limit(1);
  if (holds.error) throw new Error(`card holds read failed: ${holds.error.message}`);
  if ((holds.data ?? []).length > 0) return "job";

  const orders = await admin.from("shop_orders").select("id")
    .eq("balance_payment_method_id", pm).eq("payment_plan", "deposit_50")
    .is("balance_captured_at", null).in("status", OPEN_ORDER_STATES).limit(1);
  if (orders.error) throw new Error(`shop orders read failed: ${orders.error.message}`);
  if ((orders.data ?? []).length > 0) return "shop_order";

  const since = louisianaToday(new Date(Date.now() - SERIES_LOOKBACK_DAYS * 86_400_000));
  const series = await admin.from("jobs").select("id, stripe_payment_intent_id")
    .eq("customer_id", userId).not("recurrence_days", "is", null).is("parent_job_id", null)
    .is("series_ended_on", null).neq("status", "cancelled").gte("date_needed", since)
    .not("stripe_payment_intent_id", "is", null).limit(200);
  if (series.error) throw new Error(`repeating jobs read failed: ${series.error.message}`);
  for (const row of (series.data ?? []) as Array<{ stripe_payment_intent_id: string }>) {
    const pi = await stripe.paymentIntents.retrieve(row.stripe_payment_intent_id);
    if (idOf(pi.payment_method) === pm) return "series";
  }

  const subs = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
  const live = subs.data.filter((s) => ["active", "trialing", "past_due", "unpaid", "incomplete"].includes(s.status));
  if (live.some((s) => idOf(s.default_payment_method) === pm)) return "membership";
  if (live.some((s) => !s.default_payment_method)) {
    // That membership bills the customer's default card.
    const customer = await stripe.customers.retrieve(customerId);
    const fallback = idOf((customer as Stripe.Customer).invoice_settings?.default_payment_method);
    if (!fallback || fallback === pm) return "membership";
  }
  return null;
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

  const body = await req.json().catch(() => ({})) as { action?: unknown; payment_method_id?: unknown };
  const action = body?.action;
  if (action !== "list" && action !== "remove") return json({ error: "unknown_action" }, 400);
  const pm = typeof body.payment_method_id === "string" ? body.payment_method_id : "";
  if (action === "remove" && !PM_RE.test(pm)) return json({ error: "card_not_found" }, 404);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
  );

  let customerId: string | null = null;
  try {
    const mode = await stripeModeForParties(admin, [user.id]);
    customerId = await storedStripeCustomer(admin, user.id, mode);
    if (!customerId) return action === "list" ? json({ cards: [] }) : json({ error: "card_not_found" }, 404);
    const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });

    if (action === "list") {
      const found = await stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 100 });
      return json({
        cards: found.data.map((m) => ({
          id: m.id,
          brand: m.card?.brand ?? "",
          last4: m.card?.last4 ?? "",
          exp_month: m.card?.exp_month ?? null,
          exp_year: m.card?.exp_year ?? null,
        })),
      });
    }

    // Only a card on the caller's OWN customer: any other id reads the same as one that does not exist.
    let owner: string | null;
    try {
      owner = idOf((await stripe.paymentMethods.retrieve(pm)).customer);
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code !== "resource_missing") throw e;
      owner = null;
    }
    if (owner !== customerId) return json({ error: "card_not_found" }, 404);

    const use = await cardStillNeeded(admin, stripe, user.id, customerId, pm);
    if (use) return json({ error: "card_in_use", use }, 409);

    await stripe.paymentMethods.detach(pm);
    // Declutter keeps its own "Visa 4242" line for this card; it goes too. Stripe already refuses the card, so a
    // failure here is logged, never reported as "not removed".
    const { error: rowError } = await admin.from("declutter_buyer_cards").delete()
      .eq("user_id", user.id).eq("payment_method_id", pm);
    if (rowError) console.error(`[saved-cards] card removed at Stripe, Declutter row left: ${rowError.message}`);
    return json({ removed: true });
  } catch (error) {
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    // The customer itself is gone from Stripe: so are its cards.
    if (customerId && isMissingCustomerError(error, customerId)) {
      return action === "list" ? json({ cards: [] }) : json({ error: "card_not_found" }, 404);
    }
    console.error("[saved-cards] error:", error);
    return json({ error: "try_again" }, 503);
  }
});
