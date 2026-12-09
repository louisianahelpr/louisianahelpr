/**
 * wallet-card — JOB-393 / V-334 (fix queue 12-03, packet Q3-06). Read only.
 *
 * Says which card automatic tips are charged to: the brand and last 4 of the
 * signed-in member's wallet DEFAULT card, or null when there is none. It reads
 * exactly what auto-tip-charge charges (the stored wallet customer in the
 * caller's Stripe mode, invoice_settings.default_payment_method, a card that
 * belongs to that same customer), so "After a job" can say "Charged to Visa
 * •• 4242", or ask the poster to save a card before turning auto-tip on,
 * instead of a tip that fails with no_saved_card after every job.
 *
 * Nothing is created, attached, charged or changed: no customer is made when
 * none is stored (that is "no card"), and no Stripe id leaves this function.
 *
 * Gates: signed in, confirmed email, per-IP rate limit. Stripe mode from the
 * caller's own rows (kind "read": nothing moves).
 */
import { serve } from "../_shared/buildStamp.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { storedStripeCustomer, StripeCustomerUnavailable } from "../_shared/stripeCustomer.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

type WalletCard = { id?: string; type?: string; customer?: string | { id?: string } | null; card?: { brand?: string | null; last4?: string | null } | null };
type WalletCustomer = { deleted?: boolean; invoice_settings?: { default_payment_method?: string | WalletCard | null } | null } | null;

/** The card auto-tip-charge would charge, as brand + last 4, or null. Same test as auto-tip-charge's paymentMethodId. */
export function chargeableDefaultCard(customer: WalletCustomer, customerId: string): { brand: string; last4: string } | null {
  if (!customer || customer.deleted) return null;
  const def = customer.invoice_settings?.default_payment_method;
  if (!def || typeof def !== "object" || def.type !== "card" || !def.id) return null;
  const owner = typeof def.customer === "string" ? def.customer : def.customer?.id;
  if (owner !== customerId) return null;
  const last4 = def.card?.last4 ?? "";
  if (!/^\d{4}$/.test(last4)) return null;
  return { brand: def.card?.brand ?? "card", last4 };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const rl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 20, keyPrefix: "wallet-card" });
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

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
  );

  try {
    const mode = await stripeModeForParties(admin, [user.id], { kind: "read", caller: user.id });
    const customerId = await storedStripeCustomer(admin, user.id, mode);
    if (!customerId) return json({ card: null });
    const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });
    let customer: WalletCustomer;
    try {
      customer = await stripe.customers.retrieve(customerId, { expand: ["invoice_settings.default_payment_method"] }) as WalletCustomer;
    } catch (err) {
      // A customer deleted in Stripe has no card: the same answer auto-tip-charge reaches (wallet_customer_deleted).
      if ((err as { code?: string } | null)?.code === "resource_missing") return json({ card: null });
      throw err;
    }
    return json({ card: chargeableDefaultCard(customer, customerId) });
  } catch (error) {
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    if (error instanceof StripeCustomerUnavailable) {
      console.error(`[wallet-card] ${error.message}`);
      return json({ error: "We couldn't check your saved card just now." }, 503);
    }
    console.error("[wallet-card] error:", error);
    return json({ error: "We couldn't check your saved card just now." }, 500);
  }
});
