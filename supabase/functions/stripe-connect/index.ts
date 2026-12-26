import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { safeReturnUrl } from "../_shared/appUrl.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { stripeIdentityVerified } from "../_shared/stripeIdentity.ts";
import { isUnusableConnectAccountError } from "../_shared/stripeAccountUsable.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { syncConnectGate } from "../_shared/connectGateSync.ts";
import { stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor } from "../_shared/stripeMode.ts";
import { PAYOUT_SETUP_ACTIONS, payoutSetupPausedFor, payoutSetupPausedResponse } from "../_shared/payoutSetupPause.ts";
import { payoutSetupHireAllowed, payoutSetupNeedsHireResponse } from "../_shared/payoutSetupHire.ts";
import { featureEnabledForUser } from "../_shared/featureSwitch.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { isRejectedAccount, isRejectedAccountError } from "../_shared/livePayoutGate.ts";
import { memberHasJobPayWaiting, memberHasMoneyHistory, recordConnectChange, recordConnectFailure } from "../_shared/connectRecord.ts";
import { connectBusinessFrom, type ConnectBusiness } from "../_shared/connectBusinessType.ts";
import { connectCollectionFor } from "../_shared/connectCollection.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";

/** DEC-285: the bell notice after a clear when sale money is waiting (the Money card says the same: mny.ps.cleared). */
const CLEARED_ACCOUNT_NOTICE = "Add your bank again to get paid. Your earlier payout account can no longer be used.";

/** Q863: clears recorded in the last hour before stripe-connect stops clearing. */
const STALE_CLEAR_HOURLY_CAP = 5;
const STALE_CLEAR_KIND = "stale-clear";

/**
 * A shared TEST ACCOUNT (public.test_accounts + is_seed, the same rule that
 * puts it on the Stripe TEST key) never gets a NEW Connect account, and never
 * has the one it holds deleted and replaced, from this function.
 *
 * WHY (nightly-red #2436): every journey hires these seats, and an is_seed
 * Helpr is accept-ready only while it holds NO Stripe account (or is fully
 * payout-ready). A half-onboarded account makes accept_job_offer answer
 * `pending_setup` and every hiring journey fails. It happened twice: to
 * helper-e2e on 2026-10-15, and to eli.test.helper 5af6ce6d on 2026-10-18
 * 18:55Z. Both times a local node script called `onboard` as the seat, and
 * the second call was a lane's money proof. The ONE sanctioned seat account
 * (helper-e2e's test-mode fixture, scripts/e2e/seatStripeAccounts.mjs) is
 * already linked. A create can never return that account's id, so no create
 * for a seat is ever the sanctioned pair. A proof that needs a seller with
 * payouts uses that fixture.
 * Guard: src/test/edge/stripeConnectNoNewAccountForTestSeat.test.ts.
 */
class TestSeatConnectRefused extends Error {
  constructor(userId: string, what: string) {
    super(`[stripe-connect] refused ${what} for test account ${userId}: shared test seats never get a new Connect account`);
    this.name = "TestSeatConnectRefused";
  }
}
/**
 * The App Store review account (apple-reviewer@louisianahelpr.com, f2098932,
 * enrolled is_seed, measured on prod 2026-10-19 with no Connect account). It
 * is the ONE test account exempt from the refusal above. Apple's reviewer
 * must be able to tap "Set up payouts" and reach Stripe's (test-mode)
 * onboarding, or the build risks rejection (lead review, 2026-10-19). It is
 * not a journeys seat, so it can never break a hiring journey.
 * public.test_accounts has no purpose column, so the id lives here.
 */
const APP_REVIEW_ACCOUNT_IDS: ReadonlySet<string> = new Set(["f2098932-5563-47c3-9589-1d22cca72003"]);
const TEST_SEAT_REFUSED_MESSAGE =
  "Test accounts can't set up a new payout account. Use the sanctioned test fixture account instead.";

/** Stripe's answer to deleting an account that is already gone (the stale link reset exists to clear). */
function isAlreadyGoneError(e: unknown): boolean {
  const err = e as { statusCode?: number; code?: string; message?: string };
  return err?.statusCode === 404 ||
    err?.code === "resource_missing" ||
    err?.code === "account_invalid" ||
    (err?.message ?? "").includes("No such account");
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Not authenticated" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 401,
    });
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "",
    { global: { headers: { Authorization: authHeader } } }
  );

  const supabaseAdmin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? ""
  );

  // Hoisted so the catch below can confirm and clear an unusable Connect
  // account for the SAME authenticated caller with the SAME Stripe client,
  // without re-deriving either (Q859).
  let callerId: string | null = null;
  let stripeClient: Stripe | null = null;
  // Hoisted for the catch's error_logs row (which action failed, and whether a test account hit it).
  let failedAction: string | null = null;
  let callerTestMode = false;

  /**
   * Q859 (5) — only an ACCOUNT-SCOPED answer may clear a payout account.
   *
   * A 404 / `resource_missing` names whichever resource was missing, not the
   * Connect account: `delete_payout_method` on a method that is already gone
   * (a double tap) 404s on the EXTERNAL ACCOUNT while the Connect account is
   * perfectly healthy, and the old catch nulled that valid live
   * `stripe_account_id` — stranding the helper's balance behind an id nothing
   * pointed at any more. So a candidate error from ANY call is re-asked of the
   * one call that is about the account and nothing else,
   * `stripe.accounts.retrieve(<the id on file>)`, and the link is cleared only
   * when THAT answer says the account itself is unusable. Anything else
   * (retrieve succeeds, or fails some other way) clears nothing.
   *
   * Q859 (2) — the cached gate columns go with the id. They are written only
   * from this Connect account (stripe-connect `status` and the
   * `account.updated` webhook, both via `stripeIdentityVerified(account)` /
   * `charges_enabled` / `payouts_enabled`), so an id-less profile still
   * reading payouts_enabled=true describes an account it no longer has.
   * `stripe_identity_verified` included for the same reason: it is computed
   * from this account's requirements ledger, never from Stripe Identity
   * sessions (those are `idv_status`, left untouched).
   *
   * Q859 (3) — the clear is checked: `.select("id")` + error + row count. The
   * `.eq("stripe_account_id", accountId)` scopes it to the exact id just
   * confirmed unusable, so a concurrent reset/onboard that already replaced
   * it is not undone; that case, like an error, reports "failed" so the
   * caller is not told an account was reset when nothing was cleared.
   */
  const confirmAndClearUnusableAccount = async (
    userId: string,
    stripe: Stripe,
  ): Promise<"cleared" | "account-usable" | "failed"> => {
    const { data: onFile, error: readErr } = await supabaseAdmin
      .from("profiles")
      .select("stripe_account_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (readErr) {
      console.error(`[stripe-connect] stale-account check: profile read failed for ${userId}:`, readErr);
      return "failed";
    }
    const accountId = onFile?.stripe_account_id;
    if (!accountId) return "account-usable";

    try {
      await stripe.accounts.retrieve(accountId);
      return "account-usable";
    } catch (probeErr) {
      if (!isUnusableConnectAccountError(probeErr)) {
        console.error(
          `[stripe-connect] stale-account check: could not confirm ${accountId} for ${userId}; link left intact:`,
          probeErr instanceof Error ? probeErr.message : probeErr,
        );
        return "account-usable";
      }
    }

    // Q863 — a circuit breaker on mass clears. If STRIPE_SECRET_KEY were ever
    // another platform's key, every accounts.retrieve would answer "No such
    // account" and each helper's next Payment-settings visit would confirm
    // and clear their own link: the confirm above cannot tell "this account
    // is gone" from "this key cannot see any of our accounts". A real clear
    // is rare (a deleted or sandbox account), so more than a handful in an
    // hour means the KEY is wrong, not the accounts. Every clear is recorded
    // in error_logs (tags.kind = 'stale-clear'); once STALE_CLEAR_HOURLY_CAP
    // are recorded in the last hour, further clears are refused ("failed",
    // nothing changes) and ops is paged. A failed count also refuses: this
    // check guards a destructive write, so it fails closed.
    // Only server-written rows count: error_logs takes inserts from anon and
    // authenticated clients (client error reporting), and a client keeps its
    // own tags.source/kind, so without this filter a signed-out visitor could
    // post five forged rows an hour and hold the breaker shut for everyone.
    // stamp_error_log_origin (BEFORE INSERT trigger) sets tags.origin to
    // 'server' only for non-client roles and overwrites it to 'client' for
    // anon/authenticated, so a client cannot claim it.
    // Not atomic: the count and the clear are separate statements, so
    // concurrent requests can overshoot the cap by however many run at once,
    // and a clear whose record insert fails (below) is not counted. Both are
    // accepted: this detects a wrong key, it is not an exact quota.
    const sinceIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: recentClears, error: countErr } = await supabaseAdmin
      .from("error_logs")
      .select("id", { count: "exact", head: true })
      .eq("tags->>source", "stripe-connect")
      .eq("tags->>kind", STALE_CLEAR_KIND)
      .eq("tags->>origin", "server")
      .gte("created_at", sinceIso);
    if (countErr || recentClears === null || recentClears === undefined) {
      console.error(
        `[stripe-connect] stale-account clear refused for ${userId} (${accountId}): could not count recent clears:`,
        countErr?.message ?? "count was null",
      );
      return "failed";
    }
    if (recentClears >= STALE_CLEAR_HOURLY_CAP) {
      console.error(
        `[stripe-connect] stale-account clear refused for ${userId} (${accountId}): ${recentClears} clears in the last hour (cap ${STALE_CLEAR_HOURLY_CAP})`,
      );
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "critical",
        title: "stripe-connect stopped clearing payout accounts",
        message:
          `${recentClears} payout-account links were cleared as unusable in the last hour (cap ${STALE_CLEAR_HOURLY_CAP}). ` +
          "That many usually means STRIPE_SECRET_KEY cannot see our Connect accounts (wrong platform or mode), " +
          "not that the accounts are gone. Further clears are refused until the hour rolls over. Check the key.",
        fields: { user_id: userId, account_id: accountId, clears_last_hour: recentClears },
        oncePerDayKey: "stripe-connect-stale-clear-cap",
      });
      return "failed";
    }

    const { data: clearedRows, error: clearErr } = await supabaseAdmin
      .from("profiles")
      .update({
        stripe_account_id: null,
        stripe_payouts_enabled: false,
        stripe_charges_enabled: false,
        stripe_identity_verified: false,
      })
      .eq("user_id", userId)
      .eq("stripe_account_id", accountId)
      .select("id, is_seed");
    if (clearErr || (clearedRows?.length ?? 0) === 0) {
      console.error(
        `[stripe-connect] stale-account clear did NOT happen for ${userId} (${accountId}):`,
        clearErr?.message ?? "update matched zero rows (the id on file changed concurrently)",
      );
      return "failed";
    }
    console.error(`[stripe-connect] Cleared unusable stripe_account_id ${accountId} for user ${userId}`);
    // The breaker above counts these rows. Severity 'info': one clear is
    // correct behaviour, but it removes a helper's payout link, so it goes on
    // the record (the error_logs Slack and ledger triggers see it at info
    // cadence). A failed insert is logged, not thrown: the clear already
    // happened and is correct for this account.
    // Q1436: a seed (test) account's clear is tagged seed, so it goes to the
    // daily digest and never opens an ops-ledger item
    // (public.error_log_is_seed). Measured 2026-10-07: all 4 clears on prod
    // were helper-e2e's TEST-mode account read under the live key, re-linked
    // by test-mode lanes. Source and kind are unchanged, so the breaker
    // above still counts it.
    const isSeed = (clearedRows?.[0] as { is_seed?: boolean } | undefined)?.is_seed === true;
    // Q2794 (lead + owner 2026-11-14): a clear pages ops only when the member has money history; otherwise it is a
    // record (money_history false is record-only in public.error_log_is_record_only). Source and kind are unchanged,
    // so the breaker above still counts every clear.
    const moneyHistory = await memberHasMoneyHistory(supabaseAdmin, userId);
    const { error: logErr } = await supabaseAdmin.from("error_logs").insert({
      user_id: userId,
      severity: "info",
      message: `stripe-connect cleared unusable payout account ${accountId}`,
      tags: { source: "stripe-connect", kind: STALE_CLEAR_KIND, money_history: moneyHistory, ...(isSeed ? { seed: true } : {}) },
      context: { account_id: accountId },
    });
    if (logErr) {
      console.error(`[stripe-connect] could not record the stale-clear for ${userId}:`, logErr.message);
    }
    // DEC-285: a member with money waiting is told why payout setup is back. Only future clears with a pending or
    // failed sale payout (the owner chose not to notify the 32 members swept on 11-14, Q2794). Never thrown: the
    // clear is done and correct either way.
    // JOB-325: a Helpr's job pay still to be sent is money waiting too (memberHasJobPayWaiting); before, only sale
    // payouts counted, so a Helpr's pay stalled with no word. A notice only, after the clear: nothing here gates setup.
    if (moneyHistory && !isSeed) {
      const [{ data: saleWaiting, error: waitErr }, jobPayWaiting] = await Promise.all([
        supabaseAdmin
          .from("declutter_payouts")
          .select("order_id")
          .eq("seller_id", userId)
          .in("status", ["pending", "failed"])
          .limit(1),
        memberHasJobPayWaiting(supabaseAdmin, userId),
      ]);
      const waiting = [...(saleWaiting ?? []), ...(jobPayWaiting ? [{ job_pay: true }] : [])];
      if (waitErr && waiting.length === 0) {
        console.error(`[stripe-connect] could not read waiting payouts after the clear for ${userId}:`, waitErr.message);
      } else if ((waiting?.length ?? 0) > 0) {
        const { error: noteErr } = await supabaseAdmin.from("notifications").insert({
          user_id: userId,
          title: "Add your bank again",
          message: CLEARED_ACCOUNT_NOTICE,
          type: "financial_alerts",
          link: "/profile?tab=earnings",
        });
        if (noteErr) console.error(`[stripe-connect] could not tell ${userId} their payout account was cleared:`, noteErr.message);
      }
    }
    return "cleared";
  };

  try {
    const token = authHeader.replace("Bearer ", "");
    const { data, error: authError } = await getUserTwoStep(supabaseClient, token);
    const user = data.user;
    // An invalid or expired session is the CALLER's problem: 401 tells the
    // client to sign in again. Throwing here fell to the generic catch below
    // and answered 500 "couldn't set up your payout account" (Q255).
    if (authError || !user?.email) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 401,
      });
    }
    // Q837: an unconfirmed-email caller is refused here, as Q807 refuses at
    // the table (that gate cannot see the caller behind a service-role write).
    const unconfirmedEmail = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmedEmail) return unconfirmedEmail;

    callerId = user.id;
    const body = await req.json();
    const { action } = body;
    failedAction = typeof action === "string" ? action.slice(0, 40) : null;

    // JOB-338: every action is rate limited per member, keyed on the VERIFIED caller (never a body id).
    const rl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 30, keyPrefix: "stripe-connect", subject: user.id });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

    // prod error_logs 2026-11-11 and 11-13: two members with NO payout account got the generic 500 from `status` and
    // `list_payout_methods`. Nothing on that path needs Stripe: answer the empty state from the caller's own row BEFORE
    // the Stripe mode lookup and the Stripe client, so no lookup that only matters for an account can fail it. A
    // missing profile row is no account too (it was `.single()`'s PGRST116 -> 500). A failed READ still fails: then
    // we cannot know there is no account, and "not connected" would tell a connected Helpr to connect again.
    if (action === "status" || action === "list_payout_methods") {
      const { data: own, error: ownErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (ownErr) throw new Error(`Could not load your profile — please try again (${ownErr.code ?? "no code"})`);
      if (!own?.stripe_account_id) {
        const empty = action === "status"
          ? { connected: false, details_submitted: false, payouts_enabled: false }
          : { methods: [] };
        return new Response(JSON.stringify(empty), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      }
    }

    // Stripe mode (owner 2026-10-12): a test account runs on the TEST key, everyone
    // else on the live key; decided from the caller's own row, never the body.
    const callerMode = await stripeModeForParties(supabaseAdmin, [user.id]);
    callerTestMode = callerMode === "test";
    // TEST mode is exactly "the caller is an enrolled is_seed test account".
    const callerIsTestSeat = callerMode === "test" && !APP_REVIEW_ACCOUNT_IDS.has(user.id);
    const stripe = new Stripe(stripeSecretKeyFor(callerMode), {
      apiVersion: "2025-08-27.basil",
    });
    stripeClient = stripe;

    // Payout setup pause (owner ruling 2026-10-23: Stripe closed the platform
    // account). Every action that creates a Connect account or an Account Link
    // is refused here, before any Stripe call, while the `payout_setup` switch
    // is off for this caller (fails closed). The non-Express arm of `dashboard`
    // is refused at its own Account Link below.
    // Guard: src/test/payoutSetupPausedEntryPoints.test.ts.
    if (PAYOUT_SETUP_ACTIONS.has(action) && (await payoutSetupPausedFor(supabaseAdmin, user))) {
      return payoutSetupPausedResponse(corsHeaders);
    }

    // Payout setup only after a hire (owner decision 2026-10-25: Stripe
    // rejected 45 of our 46 connected accounts, most of them opened at sign-up
    // by people nobody hired). Every member, no switch; the App Store review
    // account is exempt (it must reach Stripe's onboarding). Fails closed.
    // Guard: src/test/payoutSetupNeedsHire.test.ts.
    if (
      PAYOUT_SETUP_ACTIONS.has(action) &&
      !APP_REVIEW_ACCOUNT_IDS.has(user.id) &&
      !(await payoutSetupHireAllowed(supabaseAdmin, user.id))
    ) {
      return payoutSetupNeedsHireResponse(corsHeaders);
    }

    // M14: the member's "registered business" choice, or a 400 in their words.
    const businessOrRefusal = (b: unknown): ConnectBusiness | Response => {
      const parsed = connectBusinessFrom(b as { business_type?: unknown; company_name?: unknown });
      if (!("invalid" in parsed)) return parsed;
      return new Response(JSON.stringify({ error: parsed.invalid, reason: "invalid_business" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    };

    // Helper: get or create Connect account
    // `replacing`: the id of a REJECTED account to swap for a fresh one (owner
    // 2026-10-25: a hired Helpr whose account Stripe rejected gets a new one,
    // not a dead-end link). The new account is created FIRST and linked only
    // in place of that exact id, so a failed create changes nothing.
    // `beforeLink` runs after the create and before the link write; if it
    // throws, nothing is linked (the replacement records the old id first).
    // `business` (M14): the type a NEW account is created as. An account already
    // on file is used as it is, whatever this says.
    const getOrCreateAccount = async (opts: { replacing?: string; beforeLink?: (newAccountId: string) => Promise<void>; business?: ConnectBusiness } = {}) => {
      const { data: profile, error: profileReadErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id, full_name, phone, date_of_birth, location")
        .eq("user_id", user.id)
        .single();

      if (profileReadErr) {
        // A DB error here is indistinguishable from "no profile" — profile is
        // null in both cases. Without this check, a transient DB failure causes
        // accountId to be undefined, which triggers account creation. After the
        // idempotency key expires (>24h), repeated DB failures would create
        // orphaned Express accounts and overwrite stripe_account_id.
        console.error(`[stripe-connect] getOrCreateAccount profile read failed for ${user.id}:`, profileReadErr);
        throw new Error("Could not load your profile — please try again");
      }

      let accountId = profile?.stripe_account_id;
      const replacing = opts.replacing ?? null;

      if (!accountId || (replacing !== null && accountId === replacing)) {
        if (callerIsTestSeat) throw new TestSeatConnectRefused(user.id, "accounts.create");
        const nameParts = (profile?.full_name || "").trim().split(/\s+/);
        const firstName = nameParts[0] || undefined;
        const lastName = nameParts.slice(1).join(" ") || undefined;

        let dob: { day: number; month: number; year: number } | undefined;
        if (profile?.date_of_birth) {
          const d = new Date(profile.date_of_birth);
          dob = { day: d.getUTCDate(), month: d.getUTCMonth() + 1, year: d.getUTCFullYear() };
        }

        // Idempotency keyed on the Helpr user id: if the function crashes
        // between this call and the profiles.update below, a retry returns
        // the SAME Stripe account instead of creating an orphan. Without
        // this, every crashed retry left a dangling Express account on
        // Stripe that no Helpr user pointed to.
        // M14: a registered business (LLC or corporation) gets a `company`
        // account named for the business; Stripe's onboarding collects its EIN
        // and representative. Everyone else stays an `individual`, prefilled
        // from the profile.
        const business: ConnectBusiness = opts.business ?? { type: "individual" };
        const createParams = {
          type: "express",
          country: "US",
          email: user.email,
          business_profile: {
            mcc: "7299",
            product_description: "Local job and errand services",
          },
          ...(business.type === "company"
            ? { business_type: "company" as const, company: { name: business.name } }
            : {
              business_type: "individual" as const,
              individual: {
                first_name: firstName,
                last_name: lastName,
                email: user.email,
                phone: profile?.phone || undefined,
                dob,
              },
            }),
          capabilities: {
            transfers: { requested: true },
          },
          // `daily`, not `manual`. `manual` left every free-tier helper with
          // no path from their Connect balance to their bank at all, so a
          // helper's earnings just sat in their Stripe balance forever.
          // `daily` gives everyone an automatic sweep, and since the owner
          // ended instant cash-out (2026-12-11) it is the ONLY way out: no
          // code here creates a payout. Whether a member may add a debit card
          // instead of a bank is a Stripe setting (Connect > Payouts >
          // External accounts > "Allow debit cards?"), not a parameter of this
          // call or of accountLinks. Matches what
          // the Help Center already tells every helper ("transfers to your
          // bank within 2 business days... every standard payout after that
          // is free") — that copy described a schedule that never existed.
          settings: {
            payouts: { schedule: { interval: "daily" } },
          },
          metadata: { user_id: user.id },
        } as const;
        // Q867 — Stripe replays the ORIGINAL response for a reused idempotency
        // key for 24h, even after that account was deleted or cleared. A reset
        // or a Q859 stale-account clear inside that window would get the dead
        // account back and re-link it, forever. So confirm the account the
        // create returned is usable; if it is not, it was a replay of a dead
        // account and the next attempt's key names that dead id, which a
        // replay can never return again. Bounded: three dead replays in a row
        // is not something retrying will fix.
        // A company create has its own key: Stripe refuses a reused key whose
        // parameters differ, so an individual attempt in the last 24 h must not
        // block (or be replayed for) a company one.
        const keyKind = business.type === "company" ? "-company" : "";
        let idempotencyKey = replacing
          ? `stripe-connect-create-${user.id}${keyKind}-replacing-${replacing}`
          : `stripe-connect-create-${user.id}${keyKind}`;
        let account: { id: string } | null = null;
        for (let attempt = 0; attempt < 3 && !account; attempt++) {
          const created = await stripe.accounts.create(createParams, { idempotencyKey });
          let usable = true;
          try {
            const check = await stripe.accounts.retrieve(created.id) as { deleted?: boolean };
            if (check?.deleted === true) usable = false;
          } catch (checkErr) {
            if (!isUnusableConnectAccountError(checkErr)) throw checkErr;
            usable = false;
          }
          if (usable) {
            account = created;
          } else {
            console.error(
              `[stripe-connect] create for ${user.id} returned unusable account ${created.id} (idempotent replay of a dead account); re-keying`,
            );
            idempotencyKey = `stripe-connect-create-${user.id}-after-${created.id}`;
          }
        }
        if (!account) {
          throw new Error("Could not create your payout account — please try again later");
        }
        accountId = account.id;
        if (opts.beforeLink) await opts.beforeLink(account.id);

        // Compare-and-set (Q868): link the new id only while the profile still
        // has none. A concurrent onboard or reset may have linked an account
        // since the read above, and an unscoped write would silently overwrite
        // that fresh link. `.select("id")` reads the rows back so a zero-row
        // write is seen rather than reported as linked.
        // Replacing: the cached gate columns describe the rejected account, so
        // they go with it (Q861's rule), and the write is scoped to that id.
        const linkWrite = supabaseAdmin
          .from("profiles")
          .update(
            replacing
              ? { stripe_account_id: accountId, stripe_payouts_enabled: false, stripe_charges_enabled: false, stripe_identity_verified: false }
              : { stripe_account_id: accountId },
          )
          .eq("user_id", user.id);
        const { data: linkedRows, error: profileUpdateErr } = await (replacing
          ? linkWrite.eq("stripe_account_id", replacing)
          : linkWrite.is("stripe_account_id", null)
        ).select("id");
        if (profileUpdateErr) {
          console.error(`[stripe-connect] Failed to save stripe_account_id for user ${user.id}:`, profileUpdateErr);
          throw new Error("Could not link your payout account — please try again");
        }
        if ((linkedRows?.length ?? 0) === 0) {
          // Another request linked an account first. Use the id now on file
          // instead of overwriting it. If there is none (or the re-read fails)
          // we cannot say which account is linked, so fail and let the client
          // retry.
          const { data: current, error: reReadErr } = await supabaseAdmin
            .from("profiles")
            .select("user_id, stripe_account_id")
            .eq("user_id", user.id)
            .maybeSingle();
          if (reReadErr || !current?.stripe_account_id) {
            console.error(
              `[stripe-connect] link of ${accountId} for ${user.id} matched zero rows and the re-read found no linked account:`,
              reReadErr,
            );
            throw new Error("Could not link your payout account — please try again");
          }
          if (current.stripe_account_id !== accountId) {
            console.error(
              `[stripe-connect] link of ${accountId} for ${user.id} lost to a concurrent link of ${current.stripe_account_id}; keeping the one on file (${accountId} is left unlinked at Stripe).`,
            );
          }
          accountId = current.stripe_account_id;
        }
      }

      return { accountId, profile };
    };

    /**
     * Owner 2026-10-25 (switch payout_after_hire): a hired Helpr whose payout
     * account Stripe REJECTED (requirements.disabled_reason rejected.*, or a
     * read that answers "the account has been rejected") is given a fresh
     * account instead of an Account Link that can only fail. Order: create the
     * fresh account, RECORD the old id in connect_account_retirements
     * ('pending'), link the fresh one only in place of the old id
     * (getOrCreateAccount replacing), then delete the old one at Stripe if
     * Stripe allows it and settle the record. The record comes before the swap
     * (lh-money-escrow #4), so the old id is never lost if the function dies
     * mid-way; if it cannot be written nothing is linked. A refused delete
     * (Stripe keeps an account with activity on it, which is how Yusef's reset
     * failed on 2026-10-23) does not stop the replacement: the record stays and
     * ops are told, so any balance on it stays findable. Any other read error
     * throws to the outer catch and nothing changes.
     */
    const freshIfRejected = async (accountId: string, business?: ConnectBusiness): Promise<string> => {
      if (!(await featureEnabledForUser(supabaseAdmin, "payout_after_hire", user))) return accountId;
      let rejected = false;
      try {
        rejected = isRejectedAccount(await stripe.accounts.retrieve(accountId) as { requirements?: { disabled_reason?: string | null } | null });
      } catch (readErr) {
        if (!isRejectedAccountError(readErr)) throw readErr;
        rejected = true;
      }
      if (!rejected) return accountId;

      let retirementId: string | null = null;
      const { accountId: fresh } = await getOrCreateAccount({
        replacing: accountId,
        business,
        beforeLink: async (newAccountId) => {
          const { data: recRows, error: recErr } = await supabaseAdmin
            .from("connect_account_retirements")
            .insert({
              user_id: user.id,
              stripe_account_id: accountId,
              replacement_account_id: newAccountId,
              reason: "rejected",
              delete_outcome: "pending",
            })
            .select("id");
          if (recErr || (recRows?.length ?? 0) === 0) {
            console.error(
              `[stripe-connect] could not record rejected ${accountId} before replacing it for ${user.id}; nothing linked:`,
              recErr?.message ?? "insert returned zero rows",
            );
            throw new Error("Could not set up your new payout account — please try again");
          }
          retirementId = (recRows?.[0] as { id: string }).id;
        },
      });
      if (!fresh || fresh === accountId) return fresh ?? accountId;

      let outcome: "deleted" | "already_gone" | "delete_refused" = "deleted";
      let deleteError: string | null = null;
      try {
        await stripe.accounts.del(accountId);
      } catch (delErr) {
        if (isAlreadyGoneError(delErr)) {
          outcome = "already_gone";
        } else {
          outcome = "delete_refused";
          deleteError = caughtMessage(delErr).slice(0, 500);
        }
      }
      // Settle the record written before the swap (it already holds the old
      // id). A failed settle leaves it 'pending', which is still findable.
      const { data: setRows, error: setErr } = retirementId
        ? await supabaseAdmin
          .from("connect_account_retirements")
          .update({ delete_outcome: outcome, delete_error: deleteError, replacement_account_id: fresh })
          .eq("id", retirementId)
          .select("id")
        : { data: [], error: { message: "no retirement record id" } };
      const recorded = !setErr && (setRows?.length ?? 0) > 0;
      if (!recorded) {
        console.error(
          `[stripe-connect] replaced rejected ${accountId} with ${fresh} for ${user.id}; the retirement record stays 'pending':`,
          setErr?.message ?? "update matched zero rows",
        );
      }
      if (outcome === "delete_refused" || !recorded) {
        await postSlackOpsAlert({
          kind: "money_at_risk",
          severity: "warning",
          title: outcome === "delete_refused"
            ? "A rejected payout account was replaced; Stripe kept the old one"
            : "A rejected payout account was replaced; its record is still pending",
          message:
            `Stripe rejected ${accountId}, so a hired Helpr was given a fresh payout account (${fresh}). ` +
            (outcome === "delete_refused"
              ? "Stripe refused to delete the old account, which usually means money or activity is still on it. "
              : "") +
            (recorded
              ? "The old id is in connect_account_retirements. Check its balance in the Stripe dashboard."
              : "The old id is in connect_account_retirements, still marked 'pending' (the delete's answer could not be saved)."),
          fields: { user_id: user.id, old_account_id: accountId, new_account_id: fresh, delete_outcome: outcome, delete_error: deleteError },
          oncePerDayKey: `connect-replaced-${accountId}`,
        });
      }
      // The same security notice reset sends: a payout destination changed.
      const { data: noteRows, error: noteErr } = await supabaseAdmin
        .from("notifications")
        .insert({
          user_id: user.id,
          title: "Payout account replaced",
          message:
            "Stripe closed your old payout account, so we opened a new one for you to finish. If this wasn't you, contact support immediately.",
          type: "financial_alerts",
          link: "/profile?tab=payment",
        })
        .select("id");
      if (noteErr || (noteRows?.length ?? 0) === 0) {
        console.error(
          `[stripe-connect] FAILED to send 'payout account replaced' notice to ${user.id}:`,
          noteErr?.message ?? "insert returned zero rows",
        );
      }
      return fresh;
    };

    /**
     * Which requirement set every Account Link collects: ALWAYS `eventually_due`
     * with future requirements. The identity verdict (_shared/stripeIdentity.ts)
     * is only TRUE when nothing identity-shaped is outstanding in ANY bucket, so
     * a `currently_due` link left Helprs who "finished" setup still blocked from
     * accepting (seen live 2026-10-05: ssn_last_4 eventually_due).
     */
    // Owner, 2026-10-05: Stripe setup collects EVERYTHING up front, SSN last 4
    // included, so a Helpr who finishes setup can apply and accept at once.
    // `collect` is kept for old app builds and ignored.
    // DEC-296 (owner Q21 pick A, 2026-12-15): that rule is for Helprs. A member who only sells on Declutter or
    // Shops, with no Helpr work, gets the lighter set Stripe needs now (`currently_due`), matching the 2026-11-20
    // "no ID in Declutter or Shops" rule; any doubt collects everything (_shared/connectCollection.ts).
    const collectionOptions = (_collect?: string) => connectCollectionFor(supabaseAdmin, user.id);

    // DEC-291 / FTU-0670: Stripe sends the member back to return_url when they
    // finish and to refresh_url when the link expired or Stripe needs more.
    // Both used to be the bare page, so PaymentTab's "back from Stripe" banner
    // (it reads ?connect=success|refresh) never showed. Tag each one here, on
    // the validated URL, so every caller gets it.
    const connectLinkUrls = (returnUrl: unknown) => {
      const tagged = (value: "success" | "refresh") => {
        const url = new URL(safeReturnUrl(returnUrl));
        url.searchParams.set("connect", value);
        return url.toString();
      };
      return { refresh_url: tagged("refresh"), return_url: tagged("success") };
    };

    // ─── ONBOARD: Create account + return Account Link URL ───
    // JOB-330: update_onboarding with no account on file (the stale-account path just cleared it, or a cached
    // screen) used to throw "No account connected" into the generic 500. It takes the onboard path instead.
    let noAccountYet = false;
    if (action === "update_onboarding") {
      const { data: onFile, error: onFileErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id")
        .eq("user_id", user.id)
        .single();
      if (onFileErr) throw new Error("Could not load your profile — please try again");
      if (!onFile?.stripe_account_id) noAccountYet = true;
    }
    if (noAccountYet || action === "onboard") {
      const { return_url, collect } = body;
      const business = businessOrRefusal(body);
      if (business instanceof Response) return business;
      const accountId = await freshIfRejected((await getOrCreateAccount({ business })).accountId, business);

      const accountLink = await stripe.accountLinks.create({
        account: accountId,
        ...connectLinkUrls(return_url),
        type: "account_onboarding",
        collection_options: await collectionOptions(collect),
      });

      return new Response(JSON.stringify({ success: true, url: accountLink.url, account_id: accountId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    // ─── LIST PAYOUT METHODS ───
    if (action === "list_payout_methods") {
      const { data: profile, error: profileReadErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id")
        .eq("user_id", user.id)
        .single();

      if (profileReadErr) throw new Error("Could not load your profile — please try again");

      if (!profile?.stripe_account_id) {
        return new Response(JSON.stringify({ methods: [] }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      }

      const accounts = await stripe.accounts.listExternalAccounts(profile.stripe_account_id, { limit: 10 });

      const methods = accounts.data.map((m: any) => ({
        id: m.id,
        type: m.object,
        last4: m.last4,
        bank_name: m.bank_name || null,
        brand: m.brand || null,
        default_for_currency: m.default_for_currency,
      }));

      return new Response(JSON.stringify({ methods }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    // ─── DELETE PAYOUT METHOD ───
    if (action === "delete_payout_method") {
      const { method_id } = body;
      if (!method_id) throw new Error("Missing method_id");

      const { data: profile, error: profileReadErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id")
        .eq("user_id", user.id)
        .single();

      if (profileReadErr) throw new Error("Could not load your profile — please try again");
      if (!profile?.stripe_account_id) throw new Error("No account connected");

      // Q864 — a double tap is idempotent. The second delete 404s /
      // `resource_missing` on the EXTERNAL account, which the first tap already
      // removed. That error alone cannot say WHICH resource was missing (it is
      // also the shape of a gone Connect account), so the same account-scoped
      // probe Q859 uses decides: if `accounts.retrieve(<id on file>)` succeeds,
      // the account is healthy and the method is simply not on it any more —
      // the caller's goal is met, answer success. No second security
      // notification: the first tap already sent one for the real removal.
      // Anything else (the probe fails for any reason, or a different error)
      // rethrows the ORIGINAL error to the outer catch, which keeps Q859's
      // confirm-then-clear path for a genuinely unusable account.
      try {
        await stripe.accounts.deleteExternalAccount(profile.stripe_account_id, method_id);
      } catch (deleteErr) {
        const de = deleteErr as { statusCode?: number; code?: string };
        const methodMissing = de?.statusCode === 404 || de?.code === "resource_missing";
        if (!methodMissing) throw deleteErr;
        try {
          await stripe.accounts.retrieve(profile.stripe_account_id);
        } catch {
          // Probe failed: the account itself may be the missing resource, or
          // the probe hit a network/rate-limit error. Either way it is not
          // confirmed healthy, so the original error goes to the outer catch.
          throw deleteErr;
        }
        console.warn(
          `[stripe-connect] delete_payout_method: ${method_id} already gone from healthy account ${profile.stripe_account_id} for ${user.id}; answering success (idempotent).`,
        );
        return new Response(JSON.stringify({ success: true, already_removed: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      }

      // Security alert: removing a payout method is a sensitive action.
      // Log an in-app notification so the helpr can spot account takeover
      // attempts. Stripe's hosted onboarding handles 2FA + email confirm
      // for ADDING a new method, so this closes the loop on removals.
      //
      // NOT a try/catch. PostgREST does not THROW on a database error — it
      // resolves with `{ data, error }` — so wrapping this in `try/catch` and
      // discarding the result made the catch unreachable and the failure
      // completely silent, which is the exact opposite of what the comment
      // above it claimed. Read the error off the result, and treat a zero-row
      // insert the same way: this is the user's only signal that a payout
      // destination changed on their account, so a dropped one hides exactly
      // the event an account takeover would produce. It must not block the
      // removal itself, which has already happened at Stripe.
      const { data: notifRows, error: notifyErr } = await supabaseAdmin
        .from("notifications")
        .insert({
          user_id: user.id,
          title: "Payout method removed",
          message:
            "A payout method was just removed from your account. If this wasn't you, contact support immediately.",
          type: "financial_alerts",
          link: "/profile?tab=payment",
        })
        .select("id");
      if (notifyErr || (notifRows?.length ?? 0) === 0) {
        console.error(
          `[stripe-connect] FAILED to send 'payout method removed' security notification to ${user.id} — user was NOT warned:`,
          notifyErr?.message ?? "insert returned zero rows",
        );
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    // ─── CHECK ACCOUNT STATUS ───
    if (action === "status") {
      const { data: profile, error: profileReadErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id, stripe_identity_verified, stripe_charges_enabled, stripe_payouts_enabled")
        .eq("user_id", user.id)
        .single();

      if (profileReadErr) throw new Error("Could not load your profile — please try again");

      if (!profile?.stripe_account_id) {
        return new Response(JSON.stringify({ connected: false, details_submitted: false, payouts_enabled: false }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      }

      const account = await stripe.accounts.retrieve(profile.stripe_account_id);
      const transfersCapability = account.capabilities?.transfers;

      // Q1324 ban-evasion check, then the cached gate re-synced from this
      // read (Q862/Q873). Shared with the Q1186 schedule, which runs it for
      // every Helpr whose accept waits on setup: _shared/connectGateSync.ts.
      const gate = await syncConnectGate(stripe, supabaseAdmin, user.id, profile, account);
      if (gate.kind === "banned") {
        // JOB-349: a code, so the app shows this sentence with Help instead of "couldn't reach Stripe, Retry".
        return new Response(JSON.stringify({ error: "This payout account can't be used. Please contact support.", code: "payout_account_blocked" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 403,
        });
      }

      return new Response(JSON.stringify({
        connected: true,
        details_submitted: account.details_submitted ?? false,
        payouts_enabled: account.payouts_enabled ?? false,
        charges_enabled: account.charges_enabled,
        // Stripe's identity verdict, computed from the requirements ledger —
        // NOT payouts_enabled, which Stripe grants during a grace window and
        // enforces identity on later (_shared/stripeIdentity.ts pins two live
        // accounts that had payouts_enabled while unverified). Returned so the
        // client can explain the acceptance gate from the same read that
        // refreshed the server's cache, instead of a second, divergent query.
        identity_verified: stripeIdentityVerified(account),
        transfers_status: transfersCapability || "inactive",
        requirements: account.requirements?.currently_due || [],
        // JOB-324 / JOB-328: why Stripe has payouts off (rejected.*, under_review, ...), what is overdue, and the
        // date Stripe pauses payouts if what is due is not sent, so the payout card can say which state it is in.
        disabled_reason: account.requirements?.disabled_reason ?? null,
        past_due: account.requirements?.past_due ?? [],
        current_deadline: account.requirements?.current_deadline ?? null,
        account_id: account.id,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    // ─── DASHBOARD: Manage payout account ───
    if (action === "dashboard") {
      const { return_url } = body;
      const { data: profile, error: profileReadErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id")
        .eq("user_id", user.id)
        .single();

      if (profileReadErr) throw new Error("Could not load your profile — please try again");
      if (!profile?.stripe_account_id) {
        throw new Error("No payout account connected. Please add your bank first.");
      }

      const account = await stripe.accounts.retrieve(profile.stripe_account_id);

      // A non-Express account gets an Account Link below, which is setup, so it
      // is paused like onboard, before any Stripe write (the Express login link
      // manages an account; it is not setup).
      if (account.type !== "express" && (await payoutSetupPausedFor(supabaseAdmin, user))) {
        return payoutSetupPausedResponse(corsHeaders);
      }
      if (account.type !== "express" && !APP_REVIEW_ACCOUNT_IDS.has(user.id) && !(await payoutSetupHireAllowed(supabaseAdmin, user.id))) {
        return payoutSetupNeedsHireResponse(corsHeaders);
      }

      // JOB-323: the email sync is best effort and never blocks the link. It sent `individual` too, which Stripe
      // refuses on an Express account once an Account Link exists (and a company account has no `individual`), so
      // "Manage payouts on Stripe" failed for every Helpr whose payouts were on. Only `email`, and a refusal is logged.
      try {
        await stripe.accounts.update(profile.stripe_account_id, { email: user.email });
      } catch (syncErr) {
        console.error(
          `[stripe-connect] dashboard: email sync to ${profile.stripe_account_id} failed for ${user.id}; opening the link anyway:`,
          syncErr instanceof Error ? syncErr.message : syncErr,
        );
      }

      if (account.type === "express") {
        const loginLink = await stripe.accounts.createLoginLink(profile.stripe_account_id);
        return new Response(JSON.stringify({ url: loginLink.url }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      } else {
        const accountLink = await stripe.accountLinks.create({
          account: profile.stripe_account_id,
          ...connectLinkUrls(return_url),
          type: "account_onboarding",
          collection_options: await collectionOptions(),
        });
        return new Response(JSON.stringify({ url: accountLink.url }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      }
    }

    // ─── RESET: Delete old account and create fresh Express one ───
    if (action === "reset") {
      // Refused BEFORE anything is deleted at Stripe: a reset deletes the
      // seat's account (the sanctioned fixture included) and creates a new one.
      if (callerIsTestSeat) throw new TestSeatConnectRefused(user.id, "reset");
      // JOB-338: at most 3 resets a day per member, counted BEFORE anything is deleted. Each reset makes a new live
      // Express account, and the create's idempotency chain gives out after about 3 a day: a 4th reset used to delete
      // and unlink the live account and only then fail, leaving the member with no account at all.
      const resetCap = await checkRateLimit(req, { windowMs: 24 * 60 * 60_000, maxRequests: 3, keyPrefix: "stripe-connect-reset", subject: user.id });
      if (!resetCap.allowed) {
        return new Response(
          JSON.stringify({ error: "You've reset your payout account a few times today. Nothing was changed. Try again tomorrow, or contact support.", code: "reset_limit" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(resetCap.retryAfter ?? 3600) }, status: 429 },
        );
      }
      const { return_url } = body;
      // Read before anything is deleted, so a bad business name changes nothing.
      const business = businessOrRefusal(body);
      if (business instanceof Response) return business;
      const { data: profile, error: profileReadErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id")
        .eq("user_id", user.id)
        .single();

      // A DB error here is dangerous: profile would be null, causing the code
      // to skip deletion of the real account, null out stripe_account_id, and
      // orphan the existing Express account with a brand new one.
      if (profileReadErr) throw new Error("Could not load your profile — please try again");

      // A REJECTED account (payout_after_hire on) is replaced rather than
      // deleted first: Stripe may refuse that delete, and reset would then stop
      // at a dead end (owner 2026-10-25, Yusef 2026-10-23).
      if (profile?.stripe_account_id) {
        const fresh = await freshIfRejected(profile.stripe_account_id);
        if (fresh !== profile.stripe_account_id) {
          const freshLink = await stripe.accountLinks.create({
            account: fresh,
            ...connectLinkUrls(return_url),
            type: "account_onboarding",
            collection_options: await collectionOptions(),
          });
          return new Response(JSON.stringify({ success: true, url: freshLink.url, account_id: fresh }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
            status: 200,
          });
        }
      }

      if (profile?.stripe_account_id) {
        try {
          await stripe.accounts.del(profile.stripe_account_id);
        } catch (e) {
          // A failed delete used to be swallowed with `console.log` and the
          // reset carried on regardless — nulling `stripe_account_id` and
          // minting a fresh account underneath it. That is how a helper's
          // money gets stranded: Stripe REFUSES to delete a connected account
          // that still holds a balance, so the exact helper most harmed by a
          // reset (one with funds waiting to pay out) was the one whose old
          // account got orphaned while their profile was re-pointed at an
          // empty new one. Nothing in the app can reach the old account
          // afterwards, and nothing sweeps for it.
          //
          // Only "it is already gone" is a safe reason to continue — that is
          // precisely the stale-link state reset exists to clear. Anything
          // else aborts BEFORE the link is nulled, so the profile keeps
          // pointing at the account that holds the money.
          const err = e as { statusCode?: number; code?: string; message?: string };
          if (!isAlreadyGoneError(err)) {
            console.error(
              `[stripe-connect] reset ABORTED for ${user.id}: could not delete Connect account ${profile.stripe_account_id} — link left intact so any balance stays reachable:`,
              err.message,
            );
            return new Response(
              JSON.stringify({
                error:
                  "We couldn't reset your payout account — Stripe still has activity on it (this usually means money is waiting to pay out). Nothing was changed. Contact support and we'll sort it out.",
              }),
              { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 409 },
            );
          }
          console.warn(
            `[stripe-connect] reset: Connect account ${profile.stripe_account_id} was already gone at Stripe; clearing the stale link.`,
          );
        }
      }

      // Q861 — reset clears the link the same way the Q859 stale-account clear
      // does: the cached gate columns go with the id (they describe the old
      // account, and an id-less profile reading payouts_enabled=true passes a
      // gate for an account it no longer has); the write is scoped to the id
      // this call just deleted, so a concurrent onboard/reset that already
      // replaced it is not undone; and it reads back its rows, so a zero-row
      // clear is not reported as a reset. With no id on file there is nothing
      // to scope to: the flags are reset only while the id is still null, and
      // zero rows there is legitimate (a concurrent onboard linked a new
      // account, which getOrCreateAccount below then picks up).
      const oldAccountId: string | null = profile?.stripe_account_id ?? null;
      const resetClear = supabaseAdmin
        .from("profiles")
        .update({
          stripe_account_id: null,
          stripe_payouts_enabled: false,
          stripe_charges_enabled: false,
          stripe_identity_verified: false,
        })
        .eq("user_id", user.id);
      const { data: resetRows, error: resetUpdateErr } = await (oldAccountId
        ? resetClear.eq("stripe_account_id", oldAccountId)
        : resetClear.is("stripe_account_id", null)
      ).select("id");

      if (!resetUpdateErr && oldAccountId && (resetRows?.length ?? 0) === 0) {
        console.error(
          `[stripe-connect] reset: clear of ${oldAccountId} for ${user.id} matched zero rows (the id on file changed concurrently)`,
        );
        throw new Error("Your payout account changed while resetting — please try again");
      }

      if (resetUpdateErr) {
        // The Stripe account was already deleted above. If we can't null out
        // stripe_account_id, getOrCreateAccount() will find the stale (deleted)
        // account ID, return it without creating a new one, and the subsequent
        // accountLinks.create() will 404. Throw so the client can retry cleanly.
        console.error(`[stripe-connect] reset: failed to null stripe_account_id for ${user.id}:`, resetUpdateErr);
        throw new Error("Could not unlink your current payout account — please try again");
      }

      const { accountId } = await getOrCreateAccount({ business });
      // Q2368 (lead 11-03): the durable record of the reset (old and new account), which was a console line only.
      // A record, not an alert (error_log_is_record_only); a failed insert is logged, never thrown.
      await recordConnectChange(supabaseAdmin, { kind: "connect-reset", userId: user.id, oldAccountId, newAccountId: accountId });

      // Security alert: resetting the payout account deletes all saved bank
      // accounts and pending payout configuration — more destructive than
      // removing a single payout method. Mirrors the notification in
      // delete_payout_method so account takeover attempts are visible.
      //
      // Same correction as delete_payout_method above: PostgREST resolves with
      // `{ error }` rather than throwing, so the try/catch this replaces could
      // never fire and the failure was silent. Must not block the reset, which
      // has already happened.
      const { data: resetNotifRows, error: resetNotifyErr } = await supabaseAdmin
        .from("notifications")
        .insert({
          user_id: user.id,
          title: "Payout account reset",
          message:
            "Your payout account was reset and a new one created. If this wasn't you, contact support immediately.",
          type: "financial_alerts",
          link: "/profile?tab=payment",
        })
        .select("id");
      if (resetNotifyErr || (resetNotifRows?.length ?? 0) === 0) {
        console.error(
          `[stripe-connect] FAILED to send 'payout account reset' security notification to ${user.id} — user was NOT warned:`,
          resetNotifyErr?.message ?? "insert returned zero rows",
        );
      }

      const accountLink = await stripe.accountLinks.create({
        account: accountId,
        ...connectLinkUrls(return_url),
        type: "account_onboarding",
        collection_options: await collectionOptions(),
      });

      return new Response(JSON.stringify({ success: true, url: accountLink.url, account_id: accountId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    // ─── UPDATE ONBOARDING: Return new Account Link for incomplete accounts ───
    if (action === "update_onboarding") {
      const { return_url, collect } = body;
      const { data: profile, error: profileReadErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id")
        .eq("user_id", user.id)
        .single();

      if (profileReadErr) throw new Error("Could not load your profile — please try again");
      if (!profile?.stripe_account_id) throw new Error("No account connected");
      const linkAccountId = await freshIfRejected(profile.stripe_account_id);

      const accountLink = await stripe.accountLinks.create({
        account: linkAccountId,
        ...connectLinkUrls(return_url),
        type: "account_onboarding",
        collection_options: await collectionOptions(collect),
      });

      return new Response(JSON.stringify({ url: accountLink.url }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    throw new Error("Invalid action");
  } catch (error) {
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    if (error instanceof TestSeatConnectRefused) {
      console.error(error.message);
      return new Response(JSON.stringify({ error: TEST_SEAT_REFUSED_MESSAGE, reason: "test_seat_no_new_connect_account" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 403,
      });
    }
    // Log the full error so Supabase Edge Function logs surface a real
    // diagnosis (the log api only shows status codes, not response bodies,
    // so without console.error every 500 is opaque). Hundreds of v6 500s
    // were stacking up undiagnosed before this was added.
    const err = error as Error & { type?: string; code?: string; statusCode?: number };
    console.error("[stripe-connect] 500 — full error:", {
      message: err.message,
      stripe_type: err.type,
      stripe_code: err.code,
      stripe_status: err.statusCode,
      stack: err.stack?.split("\n").slice(0, 5).join("\n"),
    });

    // Stale stripe_account_id is a common 500 cause: profile points to a
    // Stripe account that was deleted (manual cleanup, test-mode purge,
    // etc.) or one from the other Stripe mode (a sandbox acct_ under the live
    // key: _shared/stripeAccountUsable.ts, #1582). The error only NOMINATES
    // the account; confirmAndClearUnusableAccount (above) confirms it with an
    // account-scoped retrieve before clearing anything (Q859).
    const isStaleAccountErr = isUnusableConnectAccountError(err);

    if (isStaleAccountErr) {
      let outcome: "cleared" | "account-usable" | "failed" = "failed";
      if (callerId && stripeClient) {
        try {
          outcome = await confirmAndClearUnusableAccount(callerId, stripeClient);
        } catch (clearErr) {
          console.error("[stripe-connect] stale-account check threw:", clearErr);
        }
      }
      if (outcome === "cleared") {
        return new Response(JSON.stringify({
          error: "Your previous payout account is no longer valid. Tap Add your bank on You › Money to start a fresh one.",
          recoverable: true,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 409 });
      }
      // Not confirmed, or not cleared: nothing changed, so the generic 500
      // below is the true answer.
    }

    // The console line above outlives nothing: edge logs age out (the 11-11 and 11-13 status/list_payout_methods
    // 500s could not be read back on 11-14). Keep the cause where it can be read later. A failed insert is logged,
    // never thrown: the member still gets the answer below. After the stale-account branch: a cleared account is a 409 with its own record.
    await recordConnectFailure(supabaseAdmin, { userId: callerId, action: failedAction, test: callerTestMode, err });
    // Client-safe generic message — the raw Stripe/PostgREST detail is already
    // in the console.error above. Returning err.message here handed schema and
    // integration internals to the caller (EF-5, hole hunt 2026-09-15).
    return new Response(JSON.stringify({ error: "We couldn't set up your payout account right now. Please try again." }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
