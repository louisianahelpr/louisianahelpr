import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { getAppUrl, buildRedirectUrl, isNativeRequest } from "../_shared/appUrl.ts";
import { NONTAXABLE_TAX_CODE } from "../_shared/salesTax.ts";
import { giftCardHandlingFeeCents } from "../_shared/posterFees.ts";
import { threeDSecureOptions } from "../_shared/threeDSecure.ts";
import { isPartyRefusal, stripeModeForParties, stripeModeRefusedResponse, StripeModeRefused, stripeSecretKeyFor, type StripeMode } from "../_shared/stripeMode.ts";
import { withWalletCustomer, StripeCustomerUnavailable } from "../_shared/stripeCustomer.ts";
import { exactDollars } from "../_shared/exactDollars.ts";
import { memberDisplayName } from "../_shared/memberDisplayName.ts";
import { checkoutSurface, closeOtherKindOpenPages, openLivePage, pageAnswer, surfaceKeySuffix, surfaceRedirects } from "../_shared/embeddedCheckout.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Directed gift card bounds, in cents. The floor mirrors the minimum
// job budget so a redeemed gift can actually fund a real job; the ceiling caps
// a single prepaid gift so a fat-fingered or abusive donation can't run up an
// unbounded charge. Both are enforced server-side — the client input is never
// trusted.
const MIN_GIFT_CENTS = 1000;  // $10
const MAX_GIFT_CENTS = 50000; // $500
const MAX_MESSAGE_LEN = 140;  // matches MAX_NOTE_LENGTH in the donate UI

// A pragmatic email shape check. The authoritative validation is that a real
// person opens the emailed claim link; this only blocks obviously-malformed
// input before we spend a Stripe round-trip on it.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Phase W: a page of this gift that was paid while the donor opened it again elsewhere.
const JUST_PAID = "That gift was just paid. It will show in your sent gifts in a moment. Nothing more was charged.";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const rl = await checkRateLimit(req, {
    windowMs: 60_000,
    maxRequests: 5,
    keyPrefix: "create-gift-card-checkout",
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "",
  );

  // Service-role client — used ONLY to resolve a picked-by-name recipient_id
  // to their real email server-side. search_profiles_by_name (the client-
  // facing RPC) deliberately never returns email; this is the one place that
  // elevated access is used, and only to reproduce exactly what a typed
  // email already does below.
  const supabaseAdmin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );

  // Expected, user-facing failures return their own status + message so the
  // client can show the real reason instead of a generic non-2xx error.
  const fail = (status: number, message: string) =>
    new Response(JSON.stringify({ error: message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status,
    });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return fail(401, "Please sign in to send a gift.");
    const token = authHeader.replace("Bearer ", "");
    const { data, error: authErr } = await getUserTwoStep(supabaseClient, token);
    if (authErr) console.error("[create-gift-card-checkout] auth.getUser error:", authErr.message);
    const user = data.user;
    if (!user?.email) return fail(401, "Your session expired — sign in again to continue.");
    // Q837: an unconfirmed-email caller is refused here, as Q807 refuses at
    // the table (that gate cannot see the caller behind a service-role write).
    const unconfirmedEmail = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmedEmail) return unconfirmedEmail;

    const body = await req.json().catch(() => ({}));
    const isNative = isNativeRequest(body);
    const amountDollars = Number(body?.amount);
    const recipientEmailRaw = typeof body?.recipient_email === "string" ? body.recipient_email : "";
    // Optional: sender picked a recipient by name via search_profiles_by_name
    // instead of typing an email. That RPC never returns email (it can't —
    // profiles SELECT RLS blocks it for anyone but the owner), so we resolve
    // the id to an email here with the service-role client, which already
    // has full-table read access. This is the exact same trust model as a
    // typed email: the sender picks who receives their own gift purchase,
    // which benefits the recipient and costs only the sender who chose it —
    // not a privilege-escalation or redirection concern.
    const recipientIdRaw = typeof body?.recipient_id === "string" ? body.recipient_id : "";
    const category = typeof body?.category === "string" ? body.category.slice(0, 40) : "Any";
    const message = typeof body?.message === "string" ? body.message.slice(0, MAX_MESSAGE_LEN) : "";
    // Presentation only — which occasion the sender picked and which card
    // design they chose. Length-capped here as well as by the column CHECK so
    // a crafted call can't stuff Stripe metadata (which has its own limits and
    // would fail the whole session create, not just this field).
    const occasion = typeof body?.occasion === "string" ? body.occasion.slice(0, 48) : "";
    const designId = typeof body?.design_id === "string" ? body.design_id.slice(0, 48) : "";

    // ── Amount validation (server-authoritative) ──
    if (!Number.isFinite(amountDollars) || amountDollars <= 0) {
      return fail(400, "Enter a gift amount.");
    }
    const amountCents = Math.round(amountDollars * 100);
    if (amountCents < MIN_GIFT_CENTS) {
      return fail(400, `The smallest gift is ${exactDollars(MIN_GIFT_CENTS)}.`);
    }
    if (amountCents > MAX_GIFT_CENTS) {
      return fail(400, `The largest single gift is ${exactDollars(MAX_GIFT_CENTS)}.`);
    }

    // ── Recipient validation ──
    // Either a typed email or a recipient_id from the name-search picker.
    // recipient_id wins if both are somehow present — it came from an actual
    // profile row, not free text.
    let recipientEmail = recipientEmailRaw.trim().toLowerCase();
    // The recipient's account id when the gift names one (picked by name).
    let recipientUserId: string | null = null;
    // FTU-0663 / FTU-1341: a member picked by name is "First L." to the sender, never their account email (the name
    // search never returns one). Null when the sender typed the email themselves.
    let recipientLabel: string | null = null;
    if (recipientIdRaw) {
      if (recipientIdRaw === user.id) {
        return fail(400, "You can't send a gift to yourself.");
      }
      // A client-supplied recipient_id must clear the SAME gate
      // search_profiles_by_name enforces (approved, not banned) before we
      // resolve it to a real email with the service-role client — otherwise
      // this path is a stronger oracle than the search RPC it's meant to
      // front for: search_profiles_by_name is rate-limited (20/min, 200/day)
      // and filters to email-verified/non-banned rows only, but a raw recipient_id
      // sent straight to this endpoint had neither check, so any client that
      // already had (or guessed) a UUID could get back "found, here's
      // proof this id exists" / "not found" plus a real email, at this
      // endpoint's own request rate rather than the RPC's — re-opening
      // exactly the scraping vector the RPC was built to close. The generic
      // "couldn't find that person" message covers BOTH "no such user" and
      // "exists but isn't eligible" so neither response distinguishes them.
      const { data: eligibleProfile, error: profileErr } = await supabaseAdmin
        .from("profiles")
        .select("user_id, full_name")
        .eq("user_id", recipientIdRaw)
        // The same entry gate search_profiles_by_name applies (Q205b: was
        // approval_status = 'approved').
        .eq("email_verified", true)
        .or("ban_status.is.null,ban_status.not.in.(temp_banned,permanently_banned)")
        .maybeSingle();
      if (profileErr || !eligibleProfile) {
        return fail(400, "We couldn't find that person. Try searching again.");
      }
      const { data: targetAuthUser, error: lookupErr } =
        await supabaseAdmin.auth.admin.getUserById(recipientIdRaw);
      if (lookupErr || !targetAuthUser?.user?.email) {
        return fail(400, "We couldn't find that person. Try searching again.");
      }
      recipientEmail = targetAuthUser.user.email.toLowerCase();
      // The id as the database spells it, not as the client sent it.
      recipientUserId = String(eligibleProfile.user_id);
      recipientLabel = memberDisplayName((eligibleProfile as { full_name?: string | null }).full_name, "a Louisiana Helpr member");
    }
    if (!EMAIL_RE.test(recipientEmail)) {
      return fail(400, "Enter a valid email for the person you're gifting.");
    }
    if (recipientEmail === user.email.toLowerCase()) {
      return fail(400, "You can't send a gift to yourself.");
    }

    // ── Charge math ──
    // The donor pays the face value plus a one-time handling fee: the card
    // cost, CAPPED at $1 (`giftCardHandlingFeeCents`). La. R.S. 51:1423(B)(2)
    // bars any service fee on a gift card except a one-time handling fee of at
    // most $1 per card; before 2026-11-23 this charged the full card cost
    // ($1.06 on $25, $15.25 on $500). Louisiana Helpr absorbs the card cost
    // above $1. Guard: src/test/giftCardFeeLouisianaCap.test.ts.
    const feeCents = giftCardHandlingFeeCents(amountCents);
    const chargeCents = amountCents + feeCents;

    // Never the email's local part: the webhook shows this to the recipient (as "First L.", Q2292), and
    // an address prefix is not a name. No name on file -> the webhook says "Someone".
    const donorName =
      (user.user_metadata?.full_name as string | undefined)?.trim() ||
      (user.user_metadata?.name as string | undefined)?.trim() ||
      "";

    // ── Stripe mode (Q1750; lead decision 2026-10-15) ──
    // The BUYER's money decides. A real buyer pays LIVE whoever receives the
    // gift: real money is real, even when a test account gets it. A TEST
    // account buyer pays on the TEST key, and may gift ONLY another test
    // account: test credit sent to anyone else could be spent by a real
    // person on real jobs. A typed email counts as a test account only when it
    // is a test account's own email; an address with no account is not one.
    let stripeMode: StripeMode;
    try {
      stripeMode = await stripeModeForParties(supabaseAdmin, [user.id]);
      if (stripeMode === "test") {
        if (!recipientUserId) {
          const { data: byEmail, error: byEmailErr } = await supabaseAdmin
            .from("profiles")
            .select("user_id")
            .eq("email", recipientEmail)
            .maybeSingle();
          if (byEmailErr) throw new StripeModeRefused("lookup_failed", `gift recipient by email read failed: ${byEmailErr.message}`);
          recipientUserId = (byEmail as { user_id?: string | null } | null)?.user_id ?? null;
        }
        // Both test accounts -> test. A real (or unknown) recipient -> refused.
        const bothTest = recipientUserId !== null &&
          await stripeModeForParties(supabaseAdmin, [user.id, recipientUserId]).then(
            (mode) => mode === "test",
            (err) => {
              // A mix, or a recipient that looks like a test account without being enrolled.
              if (isPartyRefusal(err)) return false;
              throw err;
            },
          );
        if (!bothTest) {
          return fail(409, "A test account can send a gift only to another test account. Nothing was charged.");
        }
      }
    } catch (modeErr) {
      if (modeErr instanceof StripeModeRefused) return stripeModeRefusedResponse(modeErr, corsHeaders);
      throw modeErr;
    }

    const stripe = new Stripe(stripeSecretKeyFor(stripeMode), {
      apiVersion: "2025-08-27.basil",
    });

    // One wallet (Q2139, owner 2026-10-18 "verify ONCE, use EVERYWHERE"): the member's
    // one Stripe customer for this mode (_shared/stripeCustomer.ts), never a customer
    // found by email (an address can belong to someone else's old customer).

    // Carry everything the webhook needs to MINT the credit. The webhook is the
    // only thing that mints one (client mint is removed): it completes the
    // payment_status='pending' row this function pre-registers below, or
    // inserts the row if that is missing, so amount_cents and recipient_email
    // must survive here, not be re-derived.
    const sharedMeta = {
      kind: "gift_card_purchase",
      donor_id: user.id,
      donor_name: donorName,
      recipient_email: recipientEmail,
      amount_cents: String(amountCents),
      category,
      message,
      occasion,
      design_id: designId,
      // Q1906: a TEST-mode gift names the recipient account it was checked against here, so the webhook checks the
      // same account (testGiftIsTestToTest), never a different one found by email.
      ...(stripeMode === "test" && recipientUserId ? { recipient_id: recipientUserId } : {}),
    };

    // ── Which page (phase W, owner 2026-11-27: "checkout should never leave the app/site") ──
    // The website asks for Stripe's form inside our own sheet (embedded); the app and old builds keep the hosted page
    // ({url}). Same session, same metadata, same webhook either way (_shared/embeddedCheckout.ts).
    const surface = await checkoutSurface(supabaseAdmin, user, body, stripeMode);

    // ── One payable page per gift ──
    // The idempotency key collapses a double tap onto ONE page, but the two kinds of page carry different keys
    // (surfaceKeySuffix), so the same gift opened on the website after the app (or the other way round) could leave two
    // open pages, each able to charge for one gift. So an OPEN page of the other kind for this same donor, recipient
    // and amount is closed FIRST, as the Declutter cart closes one. Only pending pre-registrations from the last
    // 24 hours can still be open (a Checkout Session lives at most 24 h). A read fault fails closed (no page).
    // Accepted (lh-money-escrow review 11-27 #3): two requests at the SAME moment, one from the app and one from the
    // website, can each read before the other's row is written and each open a page. Both pages are real gifts: each
    // payment mints its own credit for the named recipient, nothing is lost, and the rate limit is 5 a minute.
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: pendingGifts, error: pendingErr } = await supabaseAdmin
      .from("gift_cards")
      .select("stripe_session_id")
      .eq("donor_id", user.id)
      .eq("recipient_email", recipientEmail)
      .eq("amount", amountCents / 100)
      .eq("payment_status", "pending")
      .gte("created_at", sinceIso);
    if (pendingErr) {
      console.error("[create-gift-card-checkout] open-page read failed:", pendingErr.message);
      return fail(503, "We couldn't start your gift just now. Nothing was charged. Please try again.");
    }
    // Pages of another Stripe mode are skipped unread (the mode is the buyer's, so they are not this gift). A refused
    // close is re-read: "paid" only when that page IS complete, a still-open one is a try-again (_shared/embeddedCheckout.ts).
    // An open page of the SAME kind made with other details (the donor changed the note, occasion or card design) is
    // closed too: the new details mint a new idempotency key below, so that old page would otherwise stay payable.
    // A page whose retrieve carries no metadata is left alone (the same as before this check).
    // Accepted (lh-money-escrow review of Q2860 #4): a same-kind page with the SAME details but other params (the wallet
    // customer was replaced meanwhile, the fee changed, an app page beside an old website hosted page (their return pages
    // differ), or a v3-keyed page from before this change, for its last 24 h) stays open beside the
    // new one. Under v3 that case was a 500 and no page. Both pages are real gifts, as in the race accepted above.
    const detailsChanged = (page: { metadata?: Record<string, string> | null }) =>
      page.metadata != null && Object.entries(sharedMeta).some(([k, v]) => (page.metadata?.[k] ?? "") !== String(v));
    const closed = await closeOtherKindOpenPages(stripe.checkout.sessions,
      ((pendingGifts ?? []) as Array<{ stripe_session_id?: string | null }>).map((r) => r.stripe_session_id), stripeMode, surface, "gift_page",
      detailsChanged);
    if (closed === "paid") return fail(409, JUST_PAID);
    if (closed === "try_again") return fail(503, "We couldn't start your gift just now. Nothing was charged. Please try again.");

    const openPage = (keyExtra: string) => withWalletCustomer(supabaseAdmin, stripe, user, stripeMode, async (customerId, walletRetry) => {
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      customer: customerId,
      // automatic_tax needs a tax location. An existing Stripe Customer with no
      // address made Stripe refuse the session (customer_tax_location_invalid,
      // proved on create-pro-checkout 2026-09-06), so save the one Checkout
      // collects (ME-043).
      customer_update: { address: "auto" as const },
      // Q2084 (owner: never eat a fee): card only (Apple Pay and Google Pay ride on
      // card), never the account default list (Klarna, Afterpay, Affirm, Cash App,
      // Amazon Pay cost more than the card fee covers), and dollars only.
      payment_method_types: ["card"],
      adaptive_pricing: { enabled: false },
      line_items: [{
        price_data: {
          currency: "usd",
          tax_behavior: "exclusive",
          product_data: {
            // User-visible: appears on the Stripe checkout page and emailed receipt.
            name: "Louisiana Helpr gift card",
            // Deep audit 1122 #4: the exact amount charged ($20.85, never $21). FTU-1341: never the recipient's email
            // (Stripe shows this on the page and the receipt); a member picked by name is "First L." (no period after it:
            // "Jane D." already ends in one).
            description: recipientLabel
              ? `A ${exactDollars(amountCents)} Louisiana Helpr gift card for ${recipientLabel}`
              : `A ${exactDollars(amountCents)} Louisiana Helpr gift card`,
            // Platform service — not subject to LA sales tax.
            tax_code: NONTAXABLE_TAX_CODE,
          },
          unit_amount: chargeCents,
        },
        quantity: 1,
      }],
      mode: "payment",
      automatic_tax: { enabled: true },
      // 3D Secure from $300 (docs/OPEN.md Q202): the hosted page runs the challenge.
      payment_method_options: threeDSecureOptions(chargeCents),
      payment_intent_data: { metadata: sharedMeta },
      // The Gift Card PROFILE TAB, directly. This is where Stripe sends the
      // buyer the instant they finish paying, so a stale path here is a 404 at
      // the end of a successful purchase — the worst possible place for one.
      // `/gift-card` was a redirect onto this tab until 2026-09-23 and is gone
      // (Q194: every link we mint is the current address, never a redirect).
      // Embedded (phase W): Stripe sends the tab to the same success page; closing our sheet is the way back.
      ...surfaceRedirects(surface, {
        success_url: buildRedirectUrl(`/profile?tab=gift_card&gift=success`, isNative),
        cancel_url: buildRedirectUrl(`/profile?tab=gift_card&gift=cancelled`, isNative),
      }, buildRedirectUrl(`/profile?tab=gift_card&gift=success`, false)),
      metadata: sharedMeta,
    };
    // v4 (Q2860): the key carries a digest of the WHOLE request. Stripe refuses a reused key whose params differ
    // (idempotency_error), and v3 left the note, occasion and card design out while they ride in the metadata, so a donor
    // who changed the note for the same recipient and amount within 24 h got "Something went wrong" (function_logs
    // 04:15Z 11-29). An identical retry hashes the same, so a double tap still collapses onto ONE page. The recipient
    // email is no longer spelled out in the key (the digest covers it through the metadata), which keeps the longest key
    // (test + embedded + :after:<id> + :new-wallet) well under Stripe's 255 characters. 16 hex characters (64 bits) is
    // on purpose: the key already names the donor, so only one donor's own requests could ever collide.
    const paramsDigest = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(sessionParams)))),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("").slice(0, 16);
    return await stripe.checkout.sessions.create(sessionParams, {
      // Same donor + recipient + amount + details collapses to ONE charge on a
      // double-tap or network retry. A deliberate second identical gift is rare
      // enough that sharing the key is the money-safe default; changing any field
      // mints a new session (the digest).
      // The mode is in a TEST key (lh-money-escrow review of Q1750, finding 4),
      // so the two Stripe environments never rely on keys being separate; the
      // LIVE key is unchanged.
      // v2: the wallet customer and payment methods changed the request (Q2084).
      // v3: the $1 handling-fee cap changed unit_amount (La. R.S. 51:1423(B)(2)); a v2 key would make Stripe refuse the changed request.
      // Phase W: the embedded page has its own key (":embedded"); the hosted key is unchanged. keyExtra is set only
      // for a page made again after Stripe replayed a CLOSED one (below).
      idempotencyKey: `gift-card:v4:${stripeMode === "test" ? "test:" : ""}${user.id}:${paramsDigest}:${amountCents}${surfaceKeySuffix(surface)}${keyExtra}${walletRetry ? ":new-wallet" : ""}`,
    });
    }, { adoptTagged: true });

    // A repeated idempotency key makes Stripe answer with the SAVED body of the first create ("open", with the old url
    // or client secret) after that page was closed or paid (lh-money-escrow + lh-silent-failure review 11-27), so the
    // page's LIVE status decides: a closed page is made again keyed on it, a paid one is said as paid
    // (openLivePage, _shared/embeddedCheckout.ts).
    const opened = await openLivePage(stripe.checkout.sessions, openPage, "gift_page");
    if (opened.kind === "paid") return fail(409, JUST_PAID);
    if (opened.kind === "try_again") return fail(503, "We couldn't start your gift just now. Nothing was charged. Please try again in a few minutes.");
    const session = opened.session;

    // ── Pre-register the gift BEFORE the donor can pay ──
    // Until this existed, this function did exactly ONE database operation (the
    // profiles read above) and wrote nothing at all: a gift purchase left no row
    // of any kind until the webhook landed. So a lost webhook delivery — or a
    // signature failure, which stripe-webhook deliberately answers 200 — meant
    // the donor was charged and there was nothing queryable anywhere: no row, no
    // reconciliation target, no support path. `jobs` stamps stripe_session_id at
    // checkout-open precisely so a lost session is detectable; gifts had no
    // equivalent. This is that equivalent.
    //
    // The row is written payment_status='pending', which every spend path
    // already refuses — usePostJobGiftCard.ts requires payment_status ===
    // "paid", the redeem_gift_card RPC raises on anything but 'paid', and
    // claim-gift-card rejects anything else — so a pre-registered gift is inert
    // until the webhook completes it. `status` stays at the column default rather than 'sent':
    // nothing has been sent and no claim token exists yet.
    //
    // FAIL CLOSED. If this write fails we return an error instead of the
    // checkout URL, so the donor never reaches a payment page whose outcome we
    // could not record. The Stripe session exists but is unreachable without its
    // URL, and a retry collapses onto the SAME session via the idempotency key
    // below, which then re-attempts this registration.
    const { data: preRegistered, error: preErr } = await supabaseAdmin
      .from("gift_cards")
      .insert({
        donor_id: user.id,
        recipient_email: recipientEmail,
        amount: amountCents / 100,
        status: "available",
        payment_status: "pending",
        category,
        message,
        occasion,
        design_id: designId,
        // FTU-0663: what the sender's list calls a member picked by name (null when the sender typed the email).
        recipient_label: recipientLabel,
        // FTU-0663: true only for an address the sender typed; get_my_sent_gift_cards shows the sender no other.
        recipient_email_typed: !recipientIdRaw,
        stripe_session_id: session.id,
      })
      .select("id");

    // A null `error` is not a write — check the error AND the row count.
    if (preErr) {
      // 23505 is the unique violation on gift_cards_stripe_session_id_unique_idx,
      // which means this session is ALREADY registered. That is the correct and
      // expected state when the idempotency key collapses a retry onto an
      // existing session, so it is a success, not a failure.
      if ((preErr as { code?: string }).code === "23505") {
        console.log("[create-gift-card-checkout] session already pre-registered:", session.id);
      } else {
        console.error("[create-gift-card-checkout] pre-register failed:", preErr.message, session.id);
        return fail(500, "We couldn't start your gift safely. Nothing has been charged — please try again.");
      }
    } else if (!preRegistered || preRegistered.length === 0) {
      console.error("[create-gift-card-checkout] pre-register wrote zero rows:", session.id);
      return fail(500, "We couldn't start your gift safely. Nothing has been charged — please try again.");
    }

    // Hosted: `{ url }`, exactly as before. Embedded: the client secret and the publishable key of the session's own
    // mode. The page is open here (a closed one was remade above, a paid one answered). One that cannot be shown on
    // this surface is closed, since no payment should be taken on a page the donor was never shown.
    const answer = pageAnswer(session, surface);
    if (!answer) {
      console.error(JSON.stringify({ event: "gift_page_unshowable", session: session.id, surface }));
      try {
        await stripe.checkout.sessions.expire(session.id);
      } catch (e) {
        console.error(JSON.stringify({ event: "gift_page_unshowable_close_failed", session: session.id, detail: String(e).slice(0, 200) }));
      }
      return fail(500, "Something went wrong starting your gift. Please try again.");
    }
    return new Response(JSON.stringify(answer), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    // A missing or non-test STRIPE_TEST_SECRET_KEY for a test buyer (stripeSecretKeyFor).
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    console.error("[create-gift-card-checkout] error:", error);
    return fail(500, "Something went wrong starting your gift. Please try again.");
  }
});
