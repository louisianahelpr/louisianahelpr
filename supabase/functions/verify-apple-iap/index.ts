// Verify an Apple In-App Purchase and grant the subscription tier it bought.
//
// Called by the native iOS client immediately after a successful StoreKit
// purchase. The client sends ONLY a transactionId; we re-fetch the
// authoritative transaction from Apple (see _shared/appleAppStore.ts), so a
// tampered client cannot grant itself a tier it never paid for.
//
// ── Rebuilt from the unmerged feat/apple-iap branch, which could not ship ────
//
// The branch version granted the tier with:
//
//     .update({...}).eq("id", user.id)
//
// `profiles.id` is NOT `auth.users.id`. Measured against prod on 2026-09-05:
// 43 of 43 rows have `id <> user_id` — zero match, in every case. So the UPDATE
// matched no rows, supabase-js returned `{ data: [], error: null }` (a zero-row
// write is not an error), the function returned HTTP 200 with
// `{ tier, expires_at }`, and NOTHING WAS WRITTEN. The member pays Apple real
// money and silently receives no tier, with no error anywhere to notice.
//
// The duplicate-claim guard was broken by the same mistake in the opposite
// direction: it selected `id` and compared it to `auth.uid()`, which never
// matches, so any found row read as "belongs to someone else" and a legitimate
// Restore Purchases was rejected as "linked to a different account".
//
// Hence, below: `user_id` throughout, and every write asserts it touched a row.
//
// ── Why this never REFUSES a paid purchase ──────────────────────────────────
//
// The owner's rule for a member holding both an Apple and a Stripe
// subscription is to PREVENT IT AT PURCHASE TIME, and
// `subscription_purchase_eligibility()` does that BEFORE the purchase sheet
// opens. By the time this function runs Apple has already taken the money, so
// a "you already have a subscription" refusal here would leave someone charged
// and unentitled — converting a rare double-subscription into a guaranteed
// theft. When the pre-check is bypassed, raced, or simply offline, the only
// safe move is to GRANT and FLAG. That asymmetry is deliberate.

import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders, errorResponse, jsonResponse } from "../_shared/cors.ts";
import { TIER_FEE_PERCENT, DEFAULT_TIER_FEE_PERCENT } from "../_shared/helperFees.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import {
  computeExpiry,
  expectsProduction,
  fetchAppleTransaction,
  isAppleTestAccount,
  isEntitled,
  isSandboxTransaction,
  membershipsSwitchFor,
  resolveProduct,
} from "../_shared/appleAppStore.ts";

/**
 * Rank tiers by their COMMISSION rather than a hand-written order list.
 *
 * A lower platform fee is strictly a better tier (free 12 → basic 11 → pro 10
 * → elite 8), so the fee table already encodes the ladder and cannot disagree
 * with itself. A hand-written `["basic","pro","elite"]` here would be one more
 * registry to forget when a tier is added — the exact failure that shipped
 * `price_TODO_LIVE_PLUS_*`. Add a 9% tier and it slots in correctly with no
 * change to this file.
 */
function tierRank(tier: string | null | undefined): number {
  if (!tier || tier === "free") return -DEFAULT_TIER_FEE_PERCENT;
  return -(TIER_FEE_PERCENT[tier] ?? DEFAULT_TIER_FEE_PERCENT);
}

/**
 * Q1794: a test account = a public.test_accounts row AND profiles.is_seed.
 * Fails closed. The rule lives in _shared/appleAppStore.ts (isAppleTestAccount)
 * so apple-app-store-notifications and subscription-reconciliation apply the
 * same one.
 */
async function isTestAccount(userId: string): Promise<boolean> {
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
    );
    return await isAppleTestAccount(admin, userId);
  } catch (e) {
    console.error("[verify-apple-iap] test-account read failed; refusing sandbox:", caughtMessage(e));
    return false;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const authClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "",
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return errorResponse("Missing authorization header", 401, corsHeaders);
    const { data: userData } = await getUserTwoStep(authClient, authHeader);
    const user = userData.user;
    if (!user) return errorResponse("User not authenticated", 401, corsHeaders);

    const { transactionId } = await req.json();
    if (!transactionId || typeof transactionId !== "string") {
      return errorResponse("transactionId is required", 400, corsHeaders);
    }

    // ── The trust boundary ──────────────────────────────────────────────────
    const tx = await fetchAppleTransaction(transactionId);
    const meta = resolveProduct(tx.productId);
    if (!meta) {
      return errorResponse(`Unknown product: ${tx.productId}`, 400, corsHeaders);
    }

    // ── Reject a SANDBOX transaction in a production deployment ──────────────
    // A sandbox StoreKit purchase is FREE and carries the same bundleId and the
    // same `com.helpr.*` productId as a real one, so without this check a
    // TestFlight or sandbox Apple ID grants itself a real paid tier for nothing
    // (MS-4 / EF-4). Sandbox is allowed only when the deployment opts in via
    // APPLE_IAP_ENVIRONMENT=sandbox (TestFlight / dev builds).
    //
    // Q1794 (lh-compliance-store@c16b0f0dc#1): App Review buys with SANDBOX
    // Apple IDs on the production build, so refusing every sandbox receipt
    // meant the reviewer subscribed and nothing unlocked (2.1). A sandbox
    // transaction is accepted ONLY for a test account: a public.test_accounts
    // row (no client grant; only the service role writes it) AND
    // profiles.is_seed, the same definition _shared/stripeMode.ts uses. The
    // App Review account (f2098932, 2026-10-14) is both. Any read error
    // refuses (fail closed). Everyone else still gets the refusal.
    if (expectsProduction() && isSandboxTransaction(tx)) {
      const reviewer = await isTestAccount(user.id);
      if (!reviewer) {
        console.error(
          "[verify-apple-iap] rejected SANDBOX transaction in production — user", user.id,
          "tx", tx.transactionId, "product", tx.productId,
        );
        return errorResponse("This purchase could not be verified", 400, corsHeaders);
      }
      console.warn(
        "[verify-apple-iap] accepting SANDBOX transaction for test account", user.id,
        "tx", tx.transactionId, "product", tx.productId,
      );
    }

    // ── Bind the purchase to THIS caller via appAccountToken ────────────────
    // The client sets StoreKit's `appAccountToken` to the buyer's Supabase user
    // id at purchase time, and Apple embeds it in the signed transaction — so it
    // is the authoritative link between a purchase and an account. Binding on it
    // (rather than "whoever verifies first" — the old first-claim guard below,
    // now demoted to a secondary idempotency check) means a leaked transaction
    // id (shared device, screenshot, support ticket, sandbox tester) cannot be
    // redeemed by a different account, and the genuine buyer is never 409'd off
    // their own subscription (EF-4).
    //
    // An ABSENT token is a legacy purchase from before the client set it: grant
    // and flag rather than refuse, matching the deliberate grant-and-flag
    // asymmetry documented above — refusing here would strand a real, paid
    // purchase.
    const boundToken = tx.appAccountToken ? tx.appAccountToken.toLowerCase() : null;
    if (boundToken && boundToken !== user.id.toLowerCase()) {
      console.error(
        "[verify-apple-iap] appAccountToken MISMATCH — token", tx.appAccountToken,
        "caller", user.id, "tx", tx.transactionId,
      );
      return errorResponse(
        "This App Store purchase is linked to a different Helpr account",
        403,
        corsHeaders,
      );
    }
    if (!boundToken) {
      console.error(
        "[verify-apple-iap] appAccountToken ABSENT — granting legacy purchase for user", user.id,
        "tx", tx.transactionId, "(no purchase-time account binding to verify against)",
      );
    }

    if (tx.revocationDate) {
      // Refunded or revoked. Not an entitlement, and not an error the member
      // caused — say so plainly rather than 500ing.
      return errorResponse("This purchase has been refunded or revoked", 409, corsHeaders);
    }

    const expiresAt = computeExpiry(tx, meta);

    // Granting a tier must bypass the member's own RLS.
    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
    );

    // ── Guard: one Apple subscription, one account ──────────────────────────
    // originalTransactionId is stable across renewals, so this also makes
    // Restore Purchases idempotent for the ORIGINAL buyer (same user_id → fall
    // through and re-grant, which is a no-op write of the same values).
    const { data: claimant, error: claimErr } = await admin
      .from("profiles")
      .select("user_id")
      .eq("apple_original_transaction_id", tx.originalTransactionId)
      .maybeSingle();
    if (claimErr) throw claimErr;
    if (claimant && claimant.user_id !== user.id) {
      return errorResponse(
        "This App Store purchase is already linked to a different Helpr account",
        409,
        corsHeaders,
      );
    }

    // ── Read the member's current state, to avoid a silent downgrade ────────
    const { data: current, error: readErr } = await admin
      .from("profiles")
      .select("subscription_tier, subscription_source, stripe_subscription_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (readErr) throw readErr;
    if (!current) {
      // No profile row for an authenticated user should be impossible, but a
      // blind UPDATE here is precisely how the branch version failed silently.
      console.error("[verify-apple-iap] no profile row for user", user.id);
      return errorResponse("Profile not found", 404, corsHeaders);
    }

    // Cross-platform conflict: they hold a live Stripe subscription AND just
    // bought through Apple. Should have been blocked pre-purchase; if we are
    // here it wasn't. Grant the BETTER of the two so nobody loses access they
    // are paying for, and flag it loudly — a human has to decide the refund,
    // because refunding is a money movement and this is not the seat for it.
    const conflict = !!current.stripe_subscription_id && current.subscription_source === "stripe";
    const grantedTier =
      conflict && tierRank(current.subscription_tier) > tierRank(meta.tier)
        ? current.subscription_tier!
        : meta.tier;

    const { data: updated, error: updateErr } = await admin
      .from("profiles")
      .update({
        subscription_tier: grantedTier,
        subscription_expires_at: expiresAt,
        subscription_billing_cycle: meta.cadence,
        subscription_source: "apple",
        apple_original_transaction_id: tx.originalTransactionId,
      })
      .eq("user_id", user.id)
      // .select() is what turns a zero-row write into something we can SEE.
      // Without it this returns { data: [], error: null } and reads as success
      // — the exact failure that made the branch version take money for
      // nothing. Never remove it from this write.
      .select("user_id");
    if (updateErr) throw updateErr;
    if (!updated || updated.length === 0) {
      console.error("[verify-apple-iap] grant matched ZERO rows for user", user.id);
      return errorResponse("Could not apply your membership — nothing was changed", 500, corsHeaders);
    }

    if (conflict) {
      console.error(
        "[verify-apple-iap] DOUBLE SUBSCRIPTION: user", user.id,
        "bought", meta.tier, "on Apple while holding a live Stripe subscription",
        current.stripe_subscription_id,
      );
      // Best-effort: a failure to notify must not undo a successful grant.
      try {
        await admin.from("fraud_flags").insert({
          user_id: user.id,
          flag_type: "double_subscription",
          details:
            `Bought ${meta.tier} (${meta.cadence}) via Apple while holding Stripe subscription ` +
            `${current.stripe_subscription_id}. Granted ${grantedTier}. Needs a refund decision.`,
        });
      } catch (e) {
        console.error("[verify-apple-iap] could not raise double-subscription flag:", e);
      }
    }

    // Q1849: a purchase that reached Apple without our purchase gate (a
    // pre-approved StoreKit transaction, an offer code, Restore Purchases after
    // an iOS Settings resubscribe) is still granted: Apple already charged. A
    // member the memberships switch is off for is reported so a human refunds
    // them. Asked AFTER the write, and never fails the grant. Only for a
    // transaction that entitles NOW: a Restore of a lapsed subscription writes
    // a past expiry and was not a charge (lh-money-escrow review of 54e7b92b7, #3).
    const membershipsSwitch = isEntitled(tx, meta) ? await membershipsSwitchFor(admin, user.id) : "on";
    if (membershipsSwitch !== "on") {
      try {
        await postSlackOpsAlert({
          kind: "money_at_risk",
          severity: "warning",
          title: "Apple charged a member for a membership that is switched off",
          message: membershipsSwitch === "off"
            ? "verify-apple-iap granted an Apple membership to someone the memberships switch is off for, so they are paying Apple for perks that are off. The grant was kept (Apple already charged). Refund them in App Store Connect or tell them how to cancel."
            : "verify-apple-iap granted an Apple membership, but whether the memberships switch is on for this member could not be read. The grant was kept (Apple already charged). Check the switch for this member; if it is off, refund them.",
          fields: { user_id: user.id, product: tx.productId },
          oncePerDayKey: `apple-memberships-off:${user.id}:${tx.originalTransactionId}`,
        });
      } catch (e) {
        console.error("[verify-apple-iap] memberships-off alert failed:", caughtMessage(e));
      }
    }

    return jsonResponse(
      { tier: grantedTier, expires_at: expiresAt, billing_cycle: meta.cadence, conflict },
      200,
      corsHeaders,
    );
  } catch (error) {
    console.error("[verify-apple-iap] error:", error);
    return errorResponse("Internal server error", 500, corsHeaders);
  }
});
