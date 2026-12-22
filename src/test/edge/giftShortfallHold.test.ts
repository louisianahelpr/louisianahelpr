/**
 * JOB-099 (owner 2026-12-22): a gift card that covers part of a job. The rest is HELD on the poster's card and charged
 * only when a Helpr is hired; the gift stays set aside until then and is spent in the same step. Runs the REAL
 * function source on the edge harness (Stripe and Supabase doubled). The live Stripe walk is not covered here.
 *
 * @mutate supabase/functions/create-payment/index.ts | payment_method_options: giftHold ? holdCheckoutPaymentMethodOptions(threeDSecureOptions(giftCardPartCents)) : threeDSecureOptions(giftCardPartCents), | payment_method_options: threeDSecureOptions(giftCardPartCents),
 * @mutate supabase/functions/create-payment/index.ts | gift_card_id: giftCardId, card_hold: giftHold ? "1" : "", ...giftTaxMetadata, | gift_card_id: giftCardId, ...giftTaxMetadata,
 * @mutate supabase/functions/_shared/cardHold.ts |     if (!ready) { failState = "failed"; | if (false) { failState = "failed";
 * @mutate supabase/functions/_shared/cardHold.ts |     if (giftId) await consumeHeldGift(db, jobId, giftId, job.is_seed === true); |
 * @mutate supabase/functions/_shared/cardHold.ts |       if (giftLeft) await consumeHeldGift(db, jobId, giftLeft, job.is_seed === true); |
 * @mutate supabase/functions/_shared/heldGift.ts |   if (g?.status === "redeemed" && g.job_id === jobId) return; |
 * @mutate supabase/functions/_shared/heldGift.ts |       throw new Error(`gift ${giftId} not marked spent on job ${jobId}: ${error.message}`); |
 * @mutate supabase/functions/_shared/heldGift.ts |   const { error: holdErr } = await db.from("job_payout_holds").upsert( |   const { error: holdErr } = await db.from("x").upsert(
 * @mutate supabase/functions/stripe-webhook/handlers/cardHoldCheckout.ts |   if (meta.gift_card_id && !(await keepGiftForHold(supabase, jobId, meta.gift_card_id))) { |   if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/cardHoldCheckout.ts |   const taxCents = meta.gift_card_id && !jobTaxed ? null : sessionJobTaxCents(session as any); |   const taxCents = sessionJobTaxCents(session as any);
 * @mutate supabase/functions/_shared/cardHold.ts |   if (giftId) await giveBackHeldGift(db, jobId, giftId); |
 * @mutate supabase/functions/_shared/heldGift.ts |     .eq("id", giftId).eq("status", "reserved").eq("job_id", jobId).eq("payment_status", "paid"); |     .eq("id", giftId);
 * @mutate supabase/functions/_shared/heldGift.ts |   if (error) throw new Error(`gift ${giftId} not given back after the card hold on job ${jobId} failed: ${error.message}`); |
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { CARD_HOLD_COPY } from "../../../supabase/functions/_shared/cardHoldCopy";

const AUTH = { Authorization: "Bearer test-jwt" };
const POSTER = { id: "poster-1", email: "poster@test.com" };
const HELPR = { id: "helpr-1", email: "helpr@test.com" };
const JOB = "11111111-1111-4111-8111-111111111111";
const GIFT = "gift-1";
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
type P = Record<string, unknown>;
const updates = (table: string) => scenario.writes.filter((w) => w.table === table && w.op === "update");
const spends = () => updates("gift_cards").filter((w) => (w.payload as P).status === "redeemed");
const captured = () => updates("job_card_holds").some((w) => (w.payload as P).state === "captured");

describe("JOB-099: a gift card shortfall is held, and charged only at the hire", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    setEnv({
      SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc123", STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
    });
  });

  describe("posting", () => {
    async function post(opts: { on: boolean; days: number }) {
      scenario.authUser = POSTER;
      stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
      scenario.reads.gift_cards = { rows: [{ id: GIFT, parent_credit_id: null, stripe_session_id: "cs_live_gift", recipient_id: POSTER.id }] };
      scenario.reads.jobs = { rows: [{ id: JOB, customer_id: POSTER.id, budget: 100, category: "yard_work", title: "Mow", status: "open", payment_status: "unpaid", date_needed: dayFromNow(opts.days), start_time: null }] };
      scenario.reads.job_quote_requests = { rows: [] };
      scenario.rpc.redeem_gift_card = { outcome: "partial", difference_cents: 4000 };
      scenario.rpc.feature_enabled_for_user = (a?: unknown) => opts.on && (a as { p_key?: string })?.p_key === "card_hold_at_post";
      scenario.writeSelectRows.jobs = [{ id: JOB }];
      stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_diff", url: "https://checkout.stripe.test/cs_diff" });
      const fn = await loadEdgeFunction("create-payment");
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: JOB, giftCardId: GIFT } }));
      const payload = JSON.parse(await res.text()) as P;
      const [args, o] = stripeMock.checkout.sessions.create.mock.calls[0] as [Record<string, any>, Record<string, any>];
      return { res, payload, args, o };
    }

    it("hold on: the card part is a manual capture that carries the gift, and the page says it is a hold", async () => {
      const { res, payload, args, o } = await post({ on: true, days: 2 });
      expect(res.status).toBe(200);
      expect(payload.cardHold).toBe("hold");
      expect(args.payment_method_options.card.capture_method).toBe("manual");
      expect(args.payment_method_options.link.capture_method).toBe("manual");
      expect(args.metadata).toMatchObject({ card_hold: "1", gift_card_id: GIFT });
      expect(args.payment_intent_data.metadata).toMatchObject({ card_hold: "1", gift_card_id: GIFT });
      expect(args.custom_text.submit.message).toBe(CARD_HOLD_COPY.checkout(4000));
      expect(o.apiVersion).toBe("2025-09-30.clover");
      expect(o.idempotencyKey).toMatch(/-h/);
    });

    it("hold off: the shortfall is charged at posting, as before", async () => {
      const { payload, args, o } = await post({ on: false, days: 2 });
      expect(payload).toEqual({ url: "https://checkout.stripe.test/cs_diff" });
      expect(args.payment_method_options?.card?.capture_method).toBeUndefined();
      expect(args.metadata.card_hold).toBe("");
      expect(args.custom_text).toBeUndefined();
      expect(o.apiVersion).toBeUndefined();
    });
  });

  describe("the hold checkout completes", () => {
    async function deliver(gift: P, extra: P = {}) {
      const job = { id: JOB, budget: 100, category: "cleaning", tax_kind: "item_repair", customer_fee_amount: 0, poster_fee_flat_cents: null, title: "Fix it", customer_id: POSTER.id, helper_id: null, helper_confirmed_at: null };
      scenario.reads.jobs = { rows: [job] };
      scenario.reads.gift_cards = { rows: [{ id: GIFT, ...gift }] };
      scenario.reads.job_card_holds = { rows: [{ job_id: JOB, state: "authorized", stripe_mode: "test", payment_intent_id: "pi_hold", amount_cents: 4000, onboarding_fee_cents: 0, notified_state: null, attempts: 0, intent_metadata: { gift_card_id: GIFT } }] };
      scenario.writeSelectRows = { jobs: [{ id: JOB, customer_id: POSTER.id, title: "Fix it", helper_id: null, helper_confirmed_at: null }], gift_cards: [{ id: GIFT }] };
      const metadata = { job_id: JOB, customer_id: POSTER.id, card_hold: "1", gift_card_id: GIFT };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_hold", status: "requires_capture", amount: 4000, customer: "cus_1", payment_method: "pm_1", metadata,
        latest_charge: { payment_method_details: { card: { capture_before: Math.floor(Date.now() / 1000) + 6 * 86_400 } } },
      });
      const session = { id: "cs_test_gift", livemode: false, mode: "payment", customer_email: POSTER.email, payment_status: "unpaid", total_details: { amount_tax: 0 }, payment_intent: "pi_hold", metadata, ...extra };
      const fn = await loadEdgeFunction("stripe-webhook");
      stripeMock.webhooks.constructEventAsync.mockResolvedValue({ id: "evt_gift", type: "checkout.session.completed", data: { object: session } });
      return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    }
    const heldWrite = () => updates("jobs").find((w) => (w.payload as P).payment_status === "held")?.payload as P | undefined;

    it("the job is held and a gift freed in between is set aside for it again, not spent", async () => {
      const res = await deliver({ status: "sent", job_id: null, payment_status: "paid" });
      expect(res.status).toBe(200);
      expect(heldWrite()).toBeTruthy();
      expect(updates("gift_cards").map((w) => w.payload)).toContainEqual({ status: "reserved", job_id: JOB });
      expect(spends()).toHaveLength(0);
    });

    it("tax Stripe figured on the card part alone is never stored as the job's rate", async () => {
      await deliver({ status: "reserved", job_id: JOB, payment_status: "paid" }, { total_details: { amount_tax: 400 } });
      expect(heldWrite()).toBeTruthy();
      expect(heldWrite()?.sales_tax_amount ?? null).toBeNull();
    });
  });

  describe("the hire", () => {
    function seed(gift: P | null, hold: P = {}, job: P = {}) {
      let calls = 0;
      const refused = { message: "payment_not_captured", code: "42501" };
      scenario.authUser = HELPR;
      scenario.reads.jobs = { rows: [{ id: JOB, customer_id: POSTER.id, title: "Mow", status: "accepted", payment_status: "held", helper_id: HELPR.id, helper_confirmed_at: null, offered_to_helper_id: null, direct_offer_status: null, is_group_job: false, response_deadline: new Date(Date.now() + 86_400_000).toISOString(), category: "yard_work", is_seed: false, stripe_session_id: "cs_live_held", ...job }] };
      scenario.reads.job_card_holds = { rows: [{ job_id: JOB, stripe_mode: "live", stripe_customer_id: "cus_1", payment_method_id: "pm_1", payment_intent_id: "pi_hold", state: "authorized", amount_cents: 4000, onboarding_fee_cents: 0, intent_metadata: { job_id: JOB, gift_card_id: GIFT }, capture_before: new Date(Date.now() + 5 * 86_400_000).toISOString(), place_at: null, attempts: 0, notified_state: "authorized", ...hold }] };
      scenario.reads.group_job_helpers = { rows: [] };
      scenario.reads.gift_cards = { rows: gift ? [{ id: GIFT, ...gift }] : [] };
      scenario.rpc.helper_accept_block_reason = null;
      scenario.writeSelectRows = { jobs: [{ id: JOB }], job_card_holds: [{ job_id: JOB }], gift_cards: [{ id: GIFT }], profiles: [] };
      scenario.rpcErrors = { get accept_job_offer() { return calls++ === 0 ? refused : undefined; } } as never;
      scenario.rpc.accept_job_offer = { state: "accepted" };
      stripeMock.paymentIntents.capture.mockResolvedValue({ id: "pi_hold", status: "succeeded" });
    }
    async function hire() {
      const fn = await loadEdgeFunction("create-payment");
      return fn.fetch(fn.request({ headers: AUTH, body: { action: "capture_hold", jobId: JOB } }));
    }

    it("charges the card part once and spends the gift that was set aside for this job", async () => {
      seed({ status: "reserved", job_id: JOB, payment_status: "paid" });
      expect((await hire()).status).toBe(200);
      expect(stripeMock.paymentIntents.capture).toHaveBeenCalledTimes(1);
      expect(spends()).toHaveLength(1);
      expect(spends()[0].filters).toEqual(expect.arrayContaining([
        { op: "eq", column: "id", value: GIFT }, { op: "eq", column: "status", value: "reserved" }, { op: "eq", column: "job_id", value: JOB },
      ]));
      expect(captured()).toBe(true);
    });

    it.each([["refunded", { status: "refunded", job_id: null, payment_status: "refunded" }], ["set aside for another job", { status: "reserved", job_id: "other", payment_status: "paid" }], ["missing", null]])(
      "a gift that is %s: nothing is charged and the poster is asked to pay again", async (_n, gift) => {
        seed(gift);
        await hire();
        expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
        expect(spends()).toHaveLength(0);
        expect(updates("job_card_holds").some((w) => (w.payload as P).state === "failed" && (w.payload as P).failure_code === "gift_gone")).toBe(true);
        expect(updates("jobs").some((w) => (w.payload as P).payment_status === "escrow")).toBe(false);
      });

    it("a gift write that errors after the charge leaves the claim open for the sweep, and pages", async () => {
      seed({ status: "reserved", job_id: JOB, payment_status: "paid" });
      scenario.writeErrors = { gift_cards: { message: "db down" } };
      await hire();
      expect(stripeMock.paymentIntents.capture).toHaveBeenCalledTimes(1);
      expect(captured()).toBe(false);
      expect(JSON.stringify(slackAlerts)).toContain("gift card was not marked spent");
    });

    // The job goes off the listing for good on a failed hold, so its gift must be usable again.
    const givenBack = () => updates("gift_cards").filter((w) => (w.payload as P).status === "sent");
    const offListing = () => updates("jobs").some((w) => (w.payload as P).payment_status === "failed");
    function failedHold() {
      seed({ status: "reserved", job_id: JOB, payment_status: "paid" }, { state: "failed", failure_code: "card_declined", notified_state: "failed" }, { status: "open", helper_id: null });
    }

    it("a hold that failed gives the gift back before the job leaves the listing", async () => {
      failedHold();
      await sweep();
      expect(givenBack().map((w) => w.payload)).toEqual([{ status: "sent", job_id: null }]);
      expect(givenBack()[0].filters).toEqual(expect.arrayContaining([
        { op: "eq", column: "id", value: GIFT }, { op: "eq", column: "status", value: "reserved" }, { op: "eq", column: "job_id", value: JOB }, { op: "eq", column: "payment_status", value: "paid" },
      ]));
      expect(offListing()).toBe(true);
    });

    it("a give-back that errors leaves the job 'held', so the sweep tries both again", async () => {
      failedHold();
      scenario.writeErrors = { gift_cards: { message: "db down" } };
      const body = await (await sweep()).text();
      expect(offListing()).toBe(false);
      expect(body).toContain("not given back");
    });

    // The second pass over a capture that already moved the job to escrow: card-hold-sweep finishes it.
    async function sweep() {
      const fn = await loadEdgeFunction("card-hold-sweep");
      return fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: {} }));
    }
    const HALF_DONE = [{ state: "capturing", capturing_from: "authorized", capture_amount_cents: 4000, updated_at: new Date(Date.now() - 86_400_000).toISOString() }, { payment_status: "escrow", stripe_payment_intent_id: "pi_hold" }] as const;

    it("a half-done hire run again spends the gift and closes the claim without charging twice", async () => {
      seed({ status: "reserved", job_id: JOB, payment_status: "paid" }, ...HALF_DONE);
      await sweep();
      expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
      expect(spends()).toHaveLength(1);
      expect(captured()).toBe(true);
    });

    it("a gift already spent on this job is left alone: no payout hold, no page", async () => {
      seed({ status: "redeemed", job_id: JOB, payment_status: "paid" }, ...HALF_DONE);
      scenario.writeSelectRows.gift_cards = [];
      await sweep();
      expect(captured()).toBe(true);
      expect(scenario.writes.filter((w) => w.table === "job_payout_holds")).toHaveLength(0);
      expect(JSON.stringify(slackAlerts)).not.toContain("Gift card gone");
    });

    it("a gift gone after the charge puts the payout on hold and pages", async () => {
      seed({ status: "refunded", job_id: null, payment_status: "refunded" }, ...HALF_DONE);
      scenario.writeSelectRows.gift_cards = [];
      await sweep();
      expect(scenario.writes.filter((w) => w.table === "job_payout_holds")).toHaveLength(1);
      expect(JSON.stringify(slackAlerts)).toContain("Gift card gone when the card was charged");
    });
  });
});
