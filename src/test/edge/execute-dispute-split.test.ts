/**
 * Unit tests for the `execute-dispute-split` Supabase edge function.
 *
 * This is the function that turns a RECORDED dispute split (poster X% /
 * helper Y%, written by `rpc_decide_dispute`) into real money: one Stripe
 * transfer to the Helpr's Connect account and one refund to the poster, both
 * off the job's original PaymentIntent — plus, when a gift card
 * funded the job, a replacement gift for the poster's share of it, because
 * that half of the escrow has no charge to reverse.
 *
 * What these tests pin down, in rough order of how much a bug would cost:
 *   - the money math, to the cent, including the shared commission helper and
 *     the non-refundable Stripe processing floor;
 *   - endpoint parity — a 100/0 split must settle like a full release and a
 *     0/100 like a full refund, or the slider lies at its extremes;
 *   - the hard cap that refuses to move more than the escrow was funded with,
 *     gift included — on a gift-funded job the transfer has no
 *     `source_transaction`, so that assertion is the only guard left;
 *   - every fail-closed precondition (group job, a gift that can't be valued,
 *     wrong state, uncaptured charge, unparseable split, non-admin caller);
 *   - idempotency, both flavours: a re-invoke of a settled split is refused,
 *     and a HALF-settled split resumes on the leg that didn't finish rather
 *     than re-paying the leg that did.
 *
 * Runs the REAL function source via the edge harness — only Stripe, Supabase,
 * Slack, and the Deno runtime are doubles. `_shared/helperFees.ts` and
 * `_shared/stripeFees.ts` are the genuine modules (see harness.ts), so the
 * commission ladder and the 2.9%+$0.30 floor under test are production's.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testModeUnderLiveKey, captureTestModeSkips } from "../helpers/testModeUnderLiveKey";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock, type SupabaseScenario } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";

/** `slackAlerts` is `unknown[]` by design — narrow it once for assertions. */
const alerts = () => slackAlerts as Array<{ title?: string }>;

const ADMIN = { id: "admin-1", email: "admin@test.com" };
const AUTH = { Authorization: "Bearer admin-jwt" };
// A real uuid: the function now validates the shape before touching the DB,
// because `= 'dispute-1'` on a uuid column comes back as an opaque 22P02.
const DISPUTE_ID = "11111111-1111-4111-8111-111111111111";
/**
 * The metadata THIS function stamps on its own ledger rows. A payout_transfers
 * or payment_refunds row without it was written by another money path, and the
 * split must refuse over it rather than count it as one of its own legs
 * (lh-money-escrow round 3, H3).
 */
const OWN_TRANSFER = { source: "execute_dispute_split", dispute_id: DISPUTE_ID };
const OWN_REFUND = { dispute_id: DISPUTE_ID };

/** $110.00 captured: a $100 budget plus a $10 poster service fee. */
const CAPTURED_CENTS = 11_000;
/** Stripe keeps 2.9% + $0.30 on that capture and never returns it. */
const STRIPE_COST_CENTS = Math.round(CAPTURED_CENTS * 0.029) + 30; // 349
/**
 * What a gift card applied to the gift-funded job: the $100 budget,
 * and nothing else. No poster service fee (waived — the donor paid the
 * processing floor when the gift was bought) and no Stripe processing cost,
 * because Stripe never touched this money.
 */
const GIFT_APPLIED_CENTS = 10_000;

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
  });
  return loadEdgeFunction("execute-dispute-split");
}

async function json(res: Response): Promise<Record<string, any>> {
  return JSON.parse(await res.text());
}

/** Find the payload of the first write to `table` with the given op. */
function writeTo(table: string, op: "insert" | "update" = "insert"): any {
  return scenario.writes.find((w) => w.table === table && w.op === op)?.payload;
}
function writesTo(table: string, op: "insert" | "update" = "update"): any[] {
  return scenario.writes.filter((w) => w.table === table && w.op === op).map((w) => w.payload);
}
/** The full write records (payload + the eq/neq/in predicate) for a table. */
function writeRecords(table: string, op: "insert" | "update" = "update") {
  return scenario.writes.filter((w) => w.table === table && w.op === op);
}

/**
 * Seed a fully executable split: decided dispute, single-helper job sitting in
 * escrow, captured PaymentIntent, active Connect account, no prior movement.
 *
 * `helperShare`/`posterShare` are written in the fraction form
 * `rpc_decide_dispute` normalises to; the percent form is exercised separately.
 */
function seedExecutable(
  s: SupabaseScenario,
  opts: {
    helperShare?: number;
    posterShare?: number;
    job?: Record<string, unknown>;
    dispute?: Record<string, unknown>;
  } = {},
) {
  const helperShare = opts.helperShare ?? 0.6;
  const posterShare = opts.posterShare ?? 1 - helperShare;

  s.authUser = ADMIN;
  s.rpc.has_role = true;

  s.reads.disputes = {
    rows: [
      {
        id: DISPUTE_ID,
        job_id: "job-1",
        status: "decided",
        payout_split: { poster: posterShare, helper: helperShare },
        decision_text: "Work was half-done.",
        execution_status: null,
        execution_transfer_id: null,
        execution_refund_id: null,
        ...opts.dispute,
      },
    ],
  };
  s.reads.jobs = {
    rows: [
      {
        id: "job-1",
        title: "Mow the lawn",
        status: "completed",
        payment_status: "escrow",
        helper_id: "helper-1",
        customer_id: "poster-1",
        budget: 100,
        urgent_fee: 0,
        helper_fee_percent: null,
        is_group_job: false,
        helpers_needed: null,
        stripe_payment_intent_id: "pi_1",
        stripe_session_id: null,
        ...opts.job,
      },
    ],
  };
  s.reads.gift_cards = { rows: [] };
  s.reads.platform_settings = { rows: [{ helper_fee_percent: 12 }] };
  // One `profiles` row serves both reads the function makes: the Connect-account
  // lookup and `getHelperFeePercent`'s tier read. 'free' → the 12% ladder rate.
  s.reads.profiles = {
    rows: [
      {
        stripe_account_id: "acct_helper",
        full_name: "Helpful Helper",
        subscription_tier: "free",
        subscription_expires_at: null,
      },
    ],
  };
  s.reads.payout_transfers = { rows: [] };
  s.reads.payment_refunds = { rows: [] };

  // The execution claim and the final job flip both assert on rows returned.
  s.writeSelectRows.disputes = [{ id: DISPUTE_ID }];
  s.writeSelectRows.jobs = [{ id: "job-1" }];

  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_1",
    status: "succeeded",
    amount_received: CAPTURED_CENTS,
    latest_charge: "ch_1",
  });
  stripeMock.accounts.retrieve.mockResolvedValue({
    id: "acct_helper",
    payouts_enabled: true,
    charges_enabled: true,
    capabilities: { transfers: "active" },
  });
  stripeMock.transfers.create.mockResolvedValue({
    id: "tr_1",
    transfer_group: "job_job-1",
  });
  stripeMock.refunds.create.mockImplementation(async (params: any) => ({
    id: "re_1",
    amount: params.amount,
    currency: "usd",
  }));
}

/**
 * Seed the same executable split, but funded by a gift card instead
 * of a card: no PaymentIntent, no checkout session, a redeemed `gift_cards`
 * row against the job, and `restore_gift_card_for_job` answering with the
 * $100 the gift applied.
 *
 * The RPC is a FUNCTION, not a fixed value, because the source asks it twice
 * for different things — once to value the gift (`p_dry_run: true`, before any
 * money moves) and once to mint the replacement (`p_dry_run: false`).
 */
function seedGiftFunded(
  s: SupabaseScenario,
  opts: Parameters<typeof seedExecutable>[1] = {},
) {
  seedExecutable(s, {
    ...opts,
    job: { stripe_payment_intent_id: null, stripe_session_id: null, ...opts.job },
  });
  s.reads.gift_cards = { rows: [{ id: "gift-1", status: "redeemed" }] };
  s.rpc.restore_gift_card_for_job = (args: any) => {
    const bps = Number(args?.p_share_bps ?? 10_000);
    const restore = Math.floor((GIFT_APPLIED_CENTS * bps) / 10_000);
    return args?.p_dry_run
      ? { outcome: "would_restore", credit_id: "gift-1", applied_cents: GIFT_APPLIED_CENTS, restore_cents: restore }
      : { outcome: "restored", credit_id: "gift-new", parent_credit_id: "gift-1", recipient_id: "poster-1", applied_cents: GIFT_APPLIED_CENTS, restore_cents: restore };
  };
}

function invoke(fn: EdgeHarness, body: unknown = { dispute_id: DISPUTE_ID }) {
  return fn.fetch(fn.request({ headers: AUTH, body }));
}

describe("execute-dispute-split edge function", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("authorization", () => {
    it("returns 200 with CORS headers for an OPTIONS preflight", async () => {
      const fn = await load();
      const res = await fn.fetch(fn.request({ method: "OPTIONS" }));
      expect(res.status).toBe(200);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    });

    it("rejects a JWT that resolves to no user", async () => {
      scenario.authUser = null;
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(401);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("rejects a valid JWT without the admin role", async () => {
      scenario.authUser = { id: "user-1", email: "u@test.com" };
      scenario.rpc.has_role = false;
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(401);
      expect((await json(res)).error).toMatch(/admin role required/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("returns 400 when dispute_id is missing", async () => {
      scenario.authUser = ADMIN;
      scenario.rpc.has_role = true;
      const fn = await load();
      const res = await invoke(fn, {});
      expect(res.status).toBe(400);
      expect((await json(res)).error).toMatch(/dispute_id required/i);
    });

    it("returns 400 — not a misleading 500 — for a dispute_id that isn't a uuid", async () => {
      // Left to Postgres this is a 22P02 cast error, which the read reports as
      // "dispute lookup failed — retry" and sends the admin round in circles.
      seedExecutable(scenario);
      const fn = await load();
      const res = await invoke(fn, { dispute_id: "dispute-1" });
      expect(res.status).toBe(400);
      expect((await json(res)).error).toMatch(/must be a uuid/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("happy path — the money math", () => {
    it("transfers the Helpr's share less commission and refunds the poster's share", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);

      // Helper leg: $100 × 60% = $60 gross; commission is the SHARED
      // helperCommissionDollars(60, 12) = round(60 × 12)/100 = $7.20;
      // $60 − $7.20 = $52.80, paid to the cent (FTU-0805, owner 2026-12-22).
      expect(body.helper_cents).toBe(5280);
      expect(body.platform_fee_cents).toBe(720);

      // Poster leg: 40% of ($110.00 captured − $3.49 Stripe) = 40% of $106.51.
      const expectedRefund = Math.round((CAPTURED_CENTS - STRIPE_COST_CENTS) * 0.4);
      expect(expectedRefund).toBe(4260);
      expect(body.refund_cents).toBe(expectedRefund);

      // Nothing may exceed what was actually captured.
      expect(body.helper_cents + body.refund_cents).toBeLessThanOrEqual(CAPTURED_CENTS);
    });

    // Q1674 (owner, 2026-10-12): a first job's $2 setup fee is kept, never
    // split back to the poster; the poster's notice says so.
    // @mutate supabase/functions/execute-dispute-split/index.ts |     setupFeeCents: pi ? setupFeeKeptCents(job) : 0, |     setupFeeCents: 0,
    // @mutate supabase/functions/execute-dispute-split/index.ts | : null, setupFeeKeptCents(job)), | : null, 0),
    it("a first job's kept $2 setup fee is not part of the poster's share, and the notice says it was kept (Q1674)", async () => {
      seedExecutable(scenario, { helperShare: 0.6, job: { onboarding_fee_amount: 2 } });
      const fn = await load();
      const body = await json(await invoke(fn));
      // 40% of ($110.00 captured − $3.49 Stripe − $2.00 kept).
      expect(body.refund_cents).toBe(Math.round((CAPTURED_CENTS - STRIPE_COST_CENTS - 200) * 0.4));
      expect(body.helper_cents).toBe(5280);
      const note = scenario.writes.find(
        (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === "poster-1",
      );
      expect(String((note?.payload as Record<string, unknown>)?.message)).toContain("account setup fee, which is paid once and never refunded");
    });

    // Q1714 (second review, N1): the poster's refund notice says what the CARD
    // charge kept — captured minus refunded, so refunded + kept is the
    // receipt's total — never only the Helpr's transfer plus commission, which
    // leaves out the card processing fee the poster also did not get back.
    // Moved here from src/test/edge/refundNotice.test.ts, which never runs this
    // function, so the registration could not fail there (vacuity run 39112066893).
    // Owner 2026-10-25: the notice names the Helpr's share and no fee, and states
    // no "kept" total (that total included the card cost).
    // @mutate supabase/functions/execute-dispute-split/index.ts | ? (agreement ? "the Helpr's share you agreed to" : "the Helpr's share under the dispute decision") | ? (agreement ? "the Helpr's share you agreed to" : "the Helpr's share under the dispute decision and the card processing fee")
    it("the poster's refund notice keeps captured minus refunded ($67.40), not the Helpr's share plus commission ($60.00)", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      const body = await json(await invoke(fn));
      expect(body.refund_cents).toBe(4260);
      expect(body.helper_cents + body.platform_fee_cents).toBe(6000);
      // The two figures this case exists to tell apart must differ here.
      expect(CAPTURED_CENTS - body.refund_cents).toBe(6740);
      const note = scenario.writes.find(
        (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === "poster-1",
      );
      const msg = String((note?.payload as Record<string, unknown>)?.message);
      expect(msg).toContain("We refunded $42.60");
      expect(msg).toContain("This refund doesn't include the Helpr's share under the dispute decision.");
      expect(msg).not.toContain("$59.20");
      expect(msg).not.toContain("$67.40");
      expect(msg).not.toMatch(/card processing|service fee|card fee|Contact support|We kept/i);
    });

    it("sends the Stripe transfer with the escrow charge and a dispute-keyed idempotency key", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      await invoke(fn);

      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      const [params, opts] = stripeMock.transfers.create.mock.calls[0];
      expect(params.amount).toBe(5280);
      expect(params.destination).toBe("acct_helper");
      // Ties the transfer to the funding charge so Stripe enforces the cap too.
      expect(params.source_transaction).toBe("ch_1");
      expect(params.metadata.dispute_id).toBe(DISPUTE_ID);
      expect(opts.idempotencyKey).toBe(`dispute-split-tr-${DISPUTE_ID}`);
    });

    it("issues the refund against the PaymentIntent with its own deterministic key", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      await invoke(fn);

      expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      const [params, opts] = stripeMock.refunds.create.mock.calls[0];
      expect(params.payment_intent).toBe("pi_1");
      expect(params.amount).toBe(4260);
      expect(opts.idempotencyKey).toBe(`dispute-split-rf-${DISPUTE_ID}`);
    });

    it("writes both ledgers so the split reconciles without a Stripe round-trip", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      await invoke(fn);

      const payout = writeTo("payout_transfers", "insert");
      expect(payout).toMatchObject({
        job_id: "job-1",
        helper_id: "helper-1",
        stripe_transfer_id: "tr_1",
        amount_cents: 5280,
        platform_fee_cents: 720,
        status: "paid",
        initiated_by: "admin",
        initiated_by_user_id: ADMIN.id,
      });
      expect(payout.metadata).toMatchObject({ source: "execute_dispute_split", dispute_id: DISPUTE_ID });
      // Q1520 (review of the export change): $52.80 owed and $52.80 sent, so the row
      // says 0 was rounded off (the earnings export reads it).
      // @mutate supabase/functions/execute-dispute-split/index.ts |         ...payoutWithheldMetadata(unroundedHelperCents, 0, helperTransferCents, helprFaultFeeCents), |
      expect(payout.metadata).toMatchObject({ onboarding_fee_cents: 0, rounding_remainder_cents: 0 });

      const refund = writeTo("payment_refunds", "insert");
      expect(refund).toMatchObject({
        job_id: "job-1",
        customer_id: "poster-1",
        stripe_refund_id: "re_1",
        amount_cents: 4260,
        is_partial: true,
        source: "dispute_split",
      });
    });

    it("settles the job to released and stamps the dispute as executed", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      const body = await json(await invoke(fn));

      expect(body.payment_status).toBe("released");
      const jobUpdate = writeTo("jobs", "update");
      expect(jobUpdate).toMatchObject({
        payment_status: "released",
        helper_fee_percent: 12,
        platform_fee_amount: 7.2,
      });

      // The claim comes first, the settlement stamp last.
      const disputeUpdates = writesTo("disputes");
      expect(disputeUpdates[0]).toMatchObject({ execution_status: "executing" });
      expect(disputeUpdates[disputeUpdates.length - 1]).toMatchObject({
        execution_status: "executed",
        execution_transfer_id: "tr_1",
        execution_refund_id: "re_1",
        execution_helper_cents: 5280,
        execution_refund_cents: 4260,
      });
    });

    it("notifies both parties, quoting the exact cents that land", async () => {
      // Notification copy says exactly the amount that lands: $52.80 reads "$52.80".
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      await invoke(fn);

      const notes = scenario.writes.filter((w) => w.table === "notifications").map((w) => w.payload as any);
      expect(notes.map((n) => n.user_id)).toEqual(
        expect.arrayContaining(["helper-1", "poster-1"]),
      );
      expect(notes.find((n) => n.user_id === "helper-1").message).toContain("$52.80");
      expect(notes.find((n) => n.user_id === "helper-1").message).not.toContain("$53");
      expect(notes.find((n) => n.user_id === "poster-1").message).toContain("$42");
    });

    // JOBS2-33 (Jobs audit 10-30): "a 60% share" was not the money (the commission comes off the share), and a
    // Helpr whose share came to $0 was told nothing.
    // @mutate supabase/functions/execute-dispute-split/index.ts | : `The dispute on "${job.title}" is settled. Your share, $${helperAmount}, is on its way to your bank${faultNote}.${READ_OUR_DECISION}`, | : `The dispute on "${job.title}" was settled with a ${Math.round(helperShare * 100)}% share to you. $${helperAmount} is on its way to your bank${faultNote}.`,
    // @mutate supabase/functions/execute-dispute-split/index.ts |       : `The dispute on "${job.title}" is settled.`; |       : `The dispute on "${job.title}" was settled with a ${Math.round(posterShare * 100)}% share to you.`;
    // @mutate supabase/functions/execute-dispute-split/index.ts |   } else if (job.helper_id && !agreement) { |   } else if (false) {
    it("JOBS2-33: the notices name dollars, never a percent share", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      await invoke(fn);
      const notes = scenario.writes.filter((w) => w.table === "notifications").map((w) => w.payload as any);
      const helper = notes.find((n) => n.user_id === "helper-1");
      expect(helper.message).toMatch(/Your share, \$52/);
      for (const n of notes) expect(n.message, n.user_id).not.toMatch(/%/);
    });

    it("JOBS2-33: a Helpr whose share is $0 is told the dispute is settled with no pay to them", async () => {
      seedExecutable(scenario, { helperShare: 0, posterShare: 1 });
      const fn = await load();
      await invoke(fn);
      const helperNotes = scenario.writes
        .filter((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === "helper-1")
        .map((w) => w.payload as any);
      expect(helperNotes).toHaveLength(1);
      expect(helperNotes[0].title).toBe("Dispute settled");
      expect(helperNotes[0].message).toMatch(/is settled with no pay to you for this job\. Tap to read our decision\.$/);
    });

    // Review of the 12-25 message fixes: a poster who got nothing back was told only that "a decision has been made".
    // @mutate supabase/functions/execute-dispute-split/index.ts |   } else if (job.customer_id && !agreement) { |   } else if (false) {
    it("each side hears how it ended exactly once, at 100/0, 60/40 and 0/100", async () => {
      for (const helperShare of [1, 0.6, 0]) {
        resetSupabaseMock();
        resetStripeMock();
        seedExecutable(scenario, { helperShare });
        const fn = await load();
        const moved = await json(await invoke(fn));
        expect(moved.success, String(helperShare)).toBe(true);
        const notes = scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert").map((w) => w.payload as any);
        expect(notes.map((n) => n.user_id).sort(), String(helperShare)).toEqual(["helper-1", "poster-1"]);
        if (helperShare === 1) {
          expect(moved.poster_returned_cents).toBe(0);
          expect(notes.find((n) => n.user_id === "poster-1")).toMatchObject({
            title: "Dispute settled",
            message: 'The dispute on "Mow the lawn" is settled with no refund to you for this job. Tap to read our decision.',
            type: "payment",
            link: "/jobs/job-1?case=1",
          });
        }
      }
    });

    it("accepts a split recorded in 0–100 percent form", async () => {
      // rpc_decide_dispute normalises percents, but it also ACCEPTS them, so a
      // historical row can hold either shape.
      seedExecutable(scenario, { dispute: { payout_split: { poster: 40, helper: 60 } } });
      const fn = await load();
      const body = await json(await invoke(fn));
      expect(body.helper_cents).toBe(5280);
      expect(body.refund_cents).toBe(4260);
    });

    it("cuts the commission from the Helpr's SHARE, not the whole budget", async () => {
      // The distinction is the whole point of a partial split: at 50% the
      // platform's cut is 12% of $50, not 12% of $100.
      seedExecutable(scenario, { helperShare: 0.5 });
      const fn = await load();
      const body = await json(await invoke(fn));
      expect(body.platform_fee_cents).toBe(600); // round(50 × 12) = 600¢
      expect(body.helper_cents).toBe(4400); // $50 − $6.00
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("endpoint parity with the full release / full refund actions", () => {
    it("a 100/0 split transfers everything and refunds nothing", async () => {
      seedExecutable(scenario, { helperShare: 1, posterShare: 0 });
      const fn = await load();
      const body = await json(await invoke(fn));

      // Identical to what release-payout would have paid: $100 − 12%.
      expect(body.helper_cents).toBe(8800);
      expect(body.refund_cents).toBe(0);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(body.payment_status).toBe("released");
    });

    it("a 0/100 split refunds the capture less Stripe's cut and transfers nothing", async () => {
      seedExecutable(scenario, { helperShare: 0, posterShare: 1 });
      const fn = await load();
      const body = await json(await invoke(fn));

      // Byte-for-byte what admin_refund_dispute returns today.
      expect(body.refund_cents).toBe(CAPTURED_CENTS - STRIPE_COST_CENTS);
      expect(body.helper_cents).toBe(0);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      // No payout row may be written for a $0 helper share — the ledger's
      // amount_cents CHECK is > 0.
      expect(writeTo("payout_transfers", "insert")).toBeUndefined();
      expect(body.payment_status).toBe("refunded");
    });

    // Owner, 2026-10-14 (never absorb a fee), with the lead's ruling: the
    // poster's leg keeps the CARD cost only, as admin_refund_dispute does, so
    // a 0/100 split and a Quick Refund return the same cents. A legacy job's
    // $10 service fee (platform_fee_percent 12) is NOT kept; a no-service-fee
    // job's card cost (customer_fee_amount, platform_fee_percent 0) is kept
    // when it is larger than the estimate.
    // @mutate supabase/functions/execute-dispute-split/index.ts |     customerFeeCents: pi ? cardCostFeeCents(job) : 0, |     customerFeeCents: 0,
    it("a 0/100 split on a LEGACY job keeps the card cost only, never its $10 service fee", async () => {
      seedExecutable(scenario, { helperShare: 0, posterShare: 1, job: { customer_fee_amount: 10, platform_fee_percent: 12 } });
      const fn = await load();
      const body = await json(await invoke(fn));
      expect(body.refund_cents).toBe(CAPTURED_CENTS - STRIPE_COST_CENTS);
    });

    it("a 0/100 split on a no-service-fee job keeps the $4.00 card fee the poster paid (larger than the estimate)", async () => {
      seedExecutable(scenario, { helperShare: 0, posterShare: 1, job: { customer_fee_amount: 4, platform_fee_percent: 0 } });
      const fn = await load();
      const body = await json(await invoke(fn));
      expect(body.refund_cents).toBe(CAPTURED_CENTS - 400);
    });

    it("pays the Helpr their share of the urgent fee too", async () => {
      // $20 urgent fee, paid WHOLE (Q362: the poster paid its card fee on
      // top); at 60% the Helpr's share is $12 → folded in with their share of the price.
      seedExecutable(scenario, { helperShare: 0.6, job: { urgent_fee: 20 } });
      const fn = await load();
      const body = await json(await invoke(fn));
      const netUrgent = 20;
      // $64.80 owed, $64.80 transferred.
      expect(body.helper_cents).toBe(Math.round((60 + netUrgent * 0.6 - 7.2) * 100));
      expect(body.helper_cents).toBeGreaterThan(5280);
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("fail-closed preconditions", () => {
    it("rejects a group job rather than paying one of N helpers", async () => {
      seedExecutable(scenario, { job: { is_group_job: true, helpers_needed: 3 } });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.error).toMatch(/group jobs/i);
      expect(body.is_group_job).toBe(true);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      // A rejected split is not "attempted" — nothing may be CLAIMED. But it
      // must still be RECORDED: a pre-claim refusal that wrote nothing left the
      // dispute's execution_status NULL, indistinguishable from a dispute
      // nobody has decided, so a decided-but-unsettled case was invisible to
      // every query. Refusals now park the dispute in the re-claimable
      // 'failed' state with the reason.
      const writes = writesTo("disputes");
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ execution_status: "failed" });
      expect(String(writes[0].execution_error)).toMatch(/group jobs/i);
    });

    it("rejects a terminal job on a FIRST attempt — that escrow was settled elsewhere", async () => {
      // No prior claim on the dispute, so a 'released' job means some other path
      // already settled this escrow. This split must not touch it.
      seedExecutable(scenario, { job: { payment_status: "released" } });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.error).toMatch(/payment_status is released/i);
      expect(body.is_resume).toBe(false);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("treats the RPC's 'pending' stamp as a first attempt, NOT a resume", async () => {
      // `rpc_decide_dispute` now stamps execution_status='pending' the moment a
      // decision is recorded, so "decided but unsettled" is a state the database
      // can be queried for. That stamp is NOT evidence a prior run moved money.
      // If it were counted as a resume it would widen the payment-state gate to
      // released/refunded on a FIRST attempt — letting this function settle a
      // split against an escrow some other path had already paid out.
      seedExecutable(scenario, {
        job: { payment_status: "released" },
        dispute: { execution_status: "pending" },
      });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.is_resume).toBe(false);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      // And the refusal is recorded, so the case stays findable.
      expect(writesTo("disputes")[0]).toMatchObject({ execution_status: "failed" });
    });

    it("records the c7a12050 refusal — an escrow with no PaymentIntent", async () => {
      // The prod case: an escrow set with no PaymentIntent, so the split is
      // correctly refused. What was wrong is what happened NEXT — the refusal
      // returned to the browser and wrote nothing, leaving a decided dispute
      // with $180 unmoved and execution_status NULL, which no query could find.
      seedExecutable(scenario, { job: { stripe_payment_intent_id: null, stripe_session_id: null } });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.error).toMatch(/payment intent/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const writes = writesTo("disputes");
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ execution_status: "failed" });
      expect(String(writes[0].execution_error)).toMatch(/payment intent/i);
    });

    it("ALLOWS a terminal job when a prior attempt of this split claimed it", async () => {
      // The transfer leg flips the job terminal (directly, and via the
      // transfer.created webhook). Without this widening, a split whose refund
      // leg failed could never be finished — the poster's share would be stuck.
      seedExecutable(scenario, {
        helperShare: 0.6,
        job: { payment_status: "released" },
        dispute: { execution_status: "failed", execution_transfer_id: "tr_1" },
      });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_1", status: "paid", amount_cents: 5280, platform_fee_cents: 720, metadata: OWN_TRANSFER }],
      };
      const fn = await load();
      const body = await json(await invoke(fn));

      expect(body.success).toBe(true);
      expect(body.resumed).toBe(true);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      expect(body.refund_cents).toBe(4260);
    });

    it("accepts payout_pending as well as escrow", async () => {
      seedExecutable(scenario, { job: { payment_status: "payout_pending" } });
      const fn = await load();
      expect((await invoke(fn)).status).toBe(200);
    });

    it("refuses a dispute that has not been decided", async () => {
      seedExecutable(scenario, { dispute: { status: "open" } });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/expected decided/i);
    });

    it("refuses a decided dispute with no usable split recorded", async () => {
      seedExecutable(scenario, { dispute: { payout_split: null } });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/no usable payout_split/i);
    });

    it("refuses a split whose shares don't add up to the whole award", async () => {
      // 0.3 + 0.3 would strand 40% of the escrow with nobody, silently.
      seedExecutable(scenario, { dispute: { payout_split: { poster: 0.3, helper: 0.3 } } });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("refuses when the PaymentIntent never captured — the DB row alone is not proof", async () => {
      seedExecutable(scenario);
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "requires_payment_method",
      });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.pi_status).toBe("requires_payment_method");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("refuses a job whose gift card is only RESERVED — the escrow can't be reconciled", async () => {
      seedExecutable(scenario);
      scenario.reads.gift_cards = { rows: [{ id: "gift-1", status: "reserved" }] };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/reserved/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("refuses a gift-funded job it cannot VALUE rather than guessing the escrow", async () => {
      seedGiftFunded(scenario);
      // PGRST202 is the real shape of this: the function exists in the repo but
      // the migration that defines it has not deployed yet.
      scenario.rpcErrors = { restore_gift_card_for_job: { message: "function not found", code: "PGRST202" } };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(503);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
    it("refuses to move more than the escrow captured, and alerts ops", async () => {
      // The poster paid a $110 session, then the budget was raised to $10,000.
      // Without the cap the transfer would come out of the platform balance.
      seedExecutable(scenario, { helperShare: 1, posterShare: 0, job: { budget: 10_000 } });
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/exceeds the captured escrow/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(alerts().some((a) => /exceeds captured escrow/i.test(a.title ?? ""))).toBe(true);
    });

    it("refuses when the fee configuration can't be read rather than guessing a rate", async () => {
      seedExecutable(scenario);
      scenario.reads.platform_settings = { error: { message: "boom" } };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(500);
      expect((await json(res)).error).toMatch(/fee configuration unavailable/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("fails closed when the duplicate-transfer check itself fails", async () => {
      seedExecutable(scenario);
      scenario.reads.payout_transfers = { error: { message: "connection reset" } };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(500);
      expect((await json(res)).error).toMatch(/duplicate-transfer check failed/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("refuses when the Helpr's Connect account is not payable", async () => {
      seedExecutable(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({
        id: "acct_helper",
        payouts_enabled: false,
        charges_enabled: true,
      });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      // The claim is walked back to a re-claimable 'failed' with the reason.
      const last = writesTo("disputes").pop();
      expect(last).toMatchObject({ execution_status: "failed" });
    });

    // Lead 2026-10-23: the split read payouts/charges only, so a REJECTED
    // account whose flags still read true was paid.
    // @mutate supabase/functions/execute-dispute-split/index.ts |     if (live.held) { |     if (false) {
    // @mutate supabase/functions/execute-dispute-split/index.ts |         `${CONNECT_HOLD_SPLIT_ERROR} (${live.kind === "platform_rejected" |         `(${live.kind === "platform_rejected"
    it("refuses an account Stripe rejected even when its flags read enabled: 409 connect_account_rejected, nothing moved", async () => {
      seedExecutable(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({
        id: "acct_helper",
        payouts_enabled: true,
        charges_enabled: true,
        capabilities: { transfers: "active" },
        requirements: { disabled_reason: "rejected.fraud" },
      });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("connect_account_rejected");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      // The marker auto-resolve-disputes sets aside (nothing moved, not "half-moved").
      expect(writesTo("disputes").pop()).toMatchObject({ execution_status: "failed", execution_error: expect.stringMatching(/^nothing moved: Stripe does not say the Helpr's payout account is payable/) });
    });

    it("Stripe refusing OUR platform: 409 stripe_platform_rejected, nothing moved", async () => {
      seedExecutable(scenario);
      stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(
        new Error("You cannot create new accounts because your account has been rejected."),
        { type: "StripeInvalidRequestError", statusCode: 400 },
      ));
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("stripe_platform_rejected");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });

  // The defect this suite used to enshrine: a gift-funded job was refused
  // outright with "resolve it with the full release or full refund action" —
  // advice that could not work, because a full refund also reverses a
  // PaymentIntent and this job has none. The gift IS the money, so the poster's
  // share has to come back as a gift.
  describe("Gift-card-funded jobs — the gift leg", () => {
    it("settles a gift-funded job with no PaymentIntent at all", async () => {
      seedGiftFunded(scenario);
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(200);
      // Never asked Stripe about a PaymentIntent that doesn't exist.
      expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      // Helper's 60% of a $100 budget less the 12% commission, paid from the
      // platform balance — no source_transaction, because there is no charge.
      expect(stripeMock.transfers.create).toHaveBeenCalled();
      const transferArgs = stripeMock.transfers.create.mock.calls[0][0];
      expect(transferArgs.amount).toBe(5280);
      expect(transferArgs.source_transaction).toBeUndefined();
      // Poster's 40% of the $100 gift, back as a gift.
      expect(body.gift_restored_cents).toBe(4000);
      expect(body.refund_cents).toBe(0);
      expect(body.poster_returned_cents).toBe(4000);
    });

    it("values the gift with a dry run BEFORE moving anything, then mints", async () => {
      seedGiftFunded(scenario);
      const fn = await load();
      await invoke(fn);

      const calls = (scenario.rpcCalls ?? []).filter((c) => c.name === "restore_gift_card_for_job");
      expect(calls).toHaveLength(2);
      expect((calls[0].args as any).p_dry_run).toBe(true);
      expect((calls[1].args as any).p_dry_run).toBe(false);
      // The poster's share is passed as basis points, never as a dollar figure
      // this side computed — the amount is the RPC's to derive.
      expect((calls[1].args as any).p_share_bps).toBe(4000);
    });

    it("refuses a gift split that would exceed what the gift actually paid", async () => {
      // $100 gift, but the budget was edited up to $10,000 afterwards.
      seedGiftFunded(scenario, { helperShare: 1, posterShare: 0, job: { budget: 10_000 } });
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/exceeds the captured escrow/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("a re-run that finds the gift already restored settles without minting a second one", async () => {
      // The database guarantees this: a partial unique index on
      // gift_cards.restored_from_job_id permits one restoration per job,
      // forever, so the second call reports the FIRST one's amount.
      seedGiftFunded(scenario, { dispute: { execution_status: "failed" } });
      scenario.rpc.restore_gift_card_for_job = (args: any) =>
        args?.p_dry_run
          ? { outcome: "already_restored", credit_id: "gift-new", applied_cents: 10_000, restore_cents: 4000 }
          : { outcome: "already_restored", credit_id: "gift-new", restore_cents: 4000 };

      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(200);
      expect(body.gift_restored_cents).toBe(4000);
      expect(body.gift_credit_id).toBe("gift-new");
    });

    it("parks the split as resumable — never silently short — if the gift can't be minted", async () => {
      seedGiftFunded(scenario);
      scenario.rpc.restore_gift_card_for_job = (args: any) =>
        args?.p_dry_run
          ? { outcome: "would_restore", credit_id: "gift-1", applied_cents: 10_000, restore_cents: 4000 }
          // A null `error` with an outcome the function never defines is NOT
          // proof the gift came back.
          : { outcome: "no_credit" };

      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(500);
      expect(alerts().some((a) => /could not return the poster's gift card/i.test(a.title ?? ""))).toBe(true);
      const failed = writesTo("disputes").find((p) => p.execution_status === "failed");
      expect(failed).toBeTruthy();
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("idempotency", () => {
    it("refuses a split that has already executed", async () => {
      seedExecutable(scenario, {
        dispute: {
          execution_status: "executed",
          execution_transfer_id: "tr_prev",
          execution_refund_id: "re_prev",
        },
      });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.error).toMatch(/already been executed/i);
      expect(body.stripe_transfer_id).toBe("tr_prev");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("refuses when the claim matches no row — another run already took it", async () => {
      seedExecutable(scenario);
      scenario.writeSelectRows.disputes = []; // claim matched zero rows
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/no longer executable/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("resumes a half-settled split: skips the paid transfer, still issues the refund", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        dispute: { execution_status: "failed", execution_transfer_id: "tr_prev" },
      });
      // The transfer leg already settled on the previous attempt.
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_prev", status: "paid", metadata: OWN_TRANSFER }],
      };
      const fn = await load();
      const body = await json(await invoke(fn));

      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      expect(body.stripe_transfer_id).toBe("tr_prev");
      expect(body.refund_cents).toBe(4260);
      expect(body.success).toBe(true);
    });

    it("skips the refund leg when a dispute_split refund is already on the ledger", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.reads.payment_refunds = {
        rows: [{ id: "pr-1", stripe_refund_id: "re_prev", source: "dispute_split", metadata: OWN_REFUND }],
      };
      const fn = await load();
      const body = await json(await invoke(fn));

      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(body.stripe_refund_id).toBe("re_prev");
    });

    it("salts the transfer idempotency key after a failed attempt so Stripe retries for real", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_dead", status: "failed", metadata: OWN_TRANSFER }],
      };
      const fn = await load();
      await invoke(fn);

      const [, opts] = stripeMock.transfers.create.mock.calls[0];
      expect(opts.idempotencyKey).toBe(`dispute-split-tr-${DISPUTE_ID}-r1`);
    });

    // Q2357: the webhook re-opens a split whose transfer was CANCELED; the re-run must be a new attempt too.
    // @mutate supabase/functions/execute-dispute-split/index.ts | (r) => r.status === "failed" \|\| r.status === "canceled").length; | (r) => r.status === "failed").length;
    it("Q2357: a CANCELED leg also salts the retry key (Stripe never replays the canceled transfer)", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_canceled", status: "canceled", metadata: OWN_TRANSFER }],
      };
      const fn = await load();
      await invoke(fn);
      const [, opts] = stripeMock.transfers.create.mock.calls[0];
      expect(opts.idempotencyKey).toBe(`dispute-split-tr-${DISPUTE_ID}-r1`);
    });

    // Q2357 review must-fix: the RE-RUN after the webhook re-opened a split whose transfer failed. Neither
    // recovery source (Stripe's list, the dispute's stamped execution_transfer_id) may adopt the dead transfer.
    // @mutate supabase/functions/execute-dispute-split/index.ts |     t?.metadata?.dispute_id === disputeId && !deadIds.has(t.id) && |     t?.metadata?.dispute_id === disputeId &&
    // @mutate supabase/functions/execute-dispute-split/index.ts |     if (!recovered && dispute.execution_transfer_id && !deadIds.has(dispute.execution_transfer_id)) { |     if (!recovered && dispute.execution_transfer_id) {
    it("Q2357: a re-run after the split's transfer failed sends the Helpr's share again, never re-sends the refund", async () => {
      seedExecutable(scenario, { helperShare: 0.6, job: { payment_status: "released" }, dispute: { execution_status: "failed", execution_transfer_id: "tr_split" } });
      scenario.reads.payout_transfers = { rows: [{ id: "pt-1", stripe_transfer_id: "tr_split", status: "failed", metadata: OWN_TRANSFER }] };
      scenario.reads.payment_refunds = { rows: [{ id: "pr-1", stripe_refund_id: "re_prev", source: "dispute_split", metadata: OWN_REFUND }] };
      stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_split", amount: 5280, amount_reversed: 0, metadata: { dispute_id: DISPUTE_ID } }] });
      stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_split", amount: 5280 });
      const fn = await load();
      await invoke(fn);
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      const [, opts] = stripeMock.transfers.create.mock.calls[0];
      expect(opts.idempotencyKey).toBe(`dispute-split-tr-${DISPUTE_ID}-r1`);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("refuses a 0%-to-Helpr split on a job whose payout already settled", async () => {
      // Would refund the poster the whole escrow on top of a transfer that
      // already left — the same money out twice.
      seedExecutable(scenario, { helperShare: 0, posterShare: 1 });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_prev", status: "paid", metadata: OWN_TRANSFER }],
      };
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(409);
      expect((await json(res)).existing_transfer_id).toBe("tr_prev");
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(alerts().some((a) => /already-settled payout/i.test(a.title ?? ""))).toBe(true);
    });

    it("survives the real failure sequence: transfer paid → refund throws → webhook releases the job → retry finishes the refund", async () => {
      // This is the sequence the entry gate used to make unreachable. The
      // transfer.created webhook matches the 'paid' ledger row this function
      // writes and flips the job escrow → released within milliseconds — so the
      // retry arrives at a terminal job with the poster's share still unpaid.
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.refunds.create.mockRejectedValueOnce(new Error("card_network_unavailable"));

      const fn = await load();
      const first = await invoke(fn);
      const firstBody = await json(first);

      expect(first.status).toBe(502);
      expect(firstBody.stripe_transfer_id).toBe("tr_1");
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      // The transfer id is banked on the dispute so the retry can resume.
      const failure = writesTo("disputes").pop();
      expect(failure).toMatchObject({ execution_status: "failed", execution_transfer_id: "tr_1" });

      // ── Now the world as the retry finds it ──
      scenario.writes.length = 0;
      scenario.reads.jobs.rows![0].payment_status = "released"; // transfer.created webhook
      scenario.reads.disputes.rows![0].execution_status = "failed";
      scenario.reads.disputes.rows![0].execution_transfer_id = "tr_1";
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_1", status: "paid", amount_cents: 5280, platform_fee_cents: 720, metadata: OWN_TRANSFER }],
      };
      stripeMock.refunds.create.mockResolvedValue({ id: "re_1", amount: 4260, currency: "usd" });

      const second = await invoke(fn);
      const body = await json(second);

      expect(second.status).toBe(200);
      expect(body.resumed).toBe(true);
      // The Helpr is NOT paid twice.
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.refunds.create).toHaveBeenCalledTimes(2); // 1 throw + 1 success
      expect(body.stripe_transfer_id).toBe("tr_1");
      expect(body.refund_cents).toBe(4260);
      expect(writeTo("payment_refunds", "insert")).toMatchObject({ amount_cents: 4260 });
      expect(writesTo("disputes").pop()).toMatchObject({
        execution_status: "executed",
        execution_transfer_id: "tr_1",
        execution_refund_id: "re_1",
      });
    });

    it("pages ops when the poster refund throws AFTER the Helpr was paid (Q1729)", async () => {
      // @mutate supabase/functions/execute-dispute-split/index.ts |       if (transferId) await pageRefundLegFailed(disputeId, job.id, transferId, refundCents, `refund failed: ${err.message}`); |       void 0;
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.refunds.create.mockRejectedValueOnce(new Error("card_network_unavailable"));
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      const paged = alerts().filter((a) => /Helpr paid, poster refund failed/.test(a.title ?? ""));
      expect(paged).toHaveLength(1);
    });

    it("pages ops when a refund comes back failed AFTER the Helpr was paid (Q1729)", async () => {
      // @mutate supabase/functions/execute-dispute-split/index.ts |       if (transferId) await pageRefundLegFailed(disputeId, job.id, transferId, refundCents, `refund ${refund.id} is ${refund.status} at Stripe`); |       void 0;
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.refunds.create.mockResolvedValueOnce({ id: "re_bad", amount: 4260, currency: "usd", status: "failed", failure_reason: "lost_or_stolen_card" });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect(alerts().filter((a) => /Helpr paid, poster refund failed/.test(a.title ?? ""))).toHaveLength(1);
    });

    it("does not page the half-settled alarm when no Helpr share moved (0/100 refund throws)", async () => {
      seedExecutable(scenario, { helperShare: 0, posterShare: 1 });
      stripeMock.refunds.create.mockRejectedValueOnce(new Error("card_network_unavailable"));
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(alerts().some((a) => /Helpr paid, poster refund failed/.test(a.title ?? ""))).toBe(false);
    });

    it("pages ops when the failure stamp itself cannot be written (Q1729: markFailed's write is checked)", async () => {
      // @mutate supabase/functions/execute-dispute-split/index.ts |         title: "Dispute split failure not recorded", |         title: "x",
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.refunds.create.mockRejectedValueOnce(new Error("card_network_unavailable"));
      // The claim write succeeds; only the failure stamp (execution_status
      // 'failed') errors.
      scenario.writeOverrides = [
        { table: "disputes", op: "update", when: (p) => p.execution_status === "failed", error: { message: "db down" } },
      ];
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect(alerts().filter((a) => /Dispute split failure not recorded/.test(a.title ?? ""))).toHaveLength(1);
    });

    it("reports the LEDGER's amount when the transfer leg is skipped, not a recomputation", async () => {
      // A subscription-tier change between attempts moves the recomputed
      // commission. What the dispute records and the admin is told must be what
      // actually left, which only the ledger knows.
      seedExecutable(scenario, {
        helperShare: 0.6,
        job: { payment_status: "released" },
        dispute: { execution_status: "failed" },
      });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_prev", status: "paid", amount_cents: 5000, platform_fee_cents: 600, metadata: OWN_TRANSFER }],
      };
      const fn = await load();
      const body = await json(await invoke(fn));

      expect(body.helper_cents).toBe(5000); // ledger, not the recomputed 5280
      expect(body.platform_fee_cents).toBe(600); // ledger, not the recomputed 720
      expect(writesTo("disputes").pop()).toMatchObject({ execution_helper_cents: 5000 });

      const jobPatch = writeTo("jobs", "update");
      expect(jobPatch.platform_fee_amount).toBe(6);
      // The rate the settled transfer was computed at stays frozen — this run
      // must not overwrite it with a live tier no money moved at.
      expect(jobPatch).not.toHaveProperty("helper_fee_percent");
    });

    it("never walks a settled dispute back to 'failed' — the loser of a race can't relabel the winner", async () => {
      seedExecutable(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({
        id: "acct_helper",
        payouts_enabled: false,
        charges_enabled: true,
      });
      const fn = await load();
      await invoke(fn);

      const failure = writeRecords("disputes").pop()!;
      expect(failure.payload).toMatchObject({ execution_status: "failed" });
      // The guard is an `.or`, NOT `.neq("execution_status","executed")`.
      // PostgREST renders neq as SQL `<>`, and `NULL <> 'executed'` is NULL —
      // so the neq form matched ZERO ROWS on every dispute whose execution had
      // never been attempted, which is precisely the set this write exists for.
      expect(failure.filters).toEqual(
        expect.arrayContaining([
          { op: "or", column: "", value: "execution_status.is.null,execution_status.neq.executed" },
        ]),
      );
    });

    it("catches a refund that reached Stripe but never reached the ledger", async () => {
      // Past Stripe's ~24h idempotency window the key protects nothing, so the
      // metadata cross-check is the only thing standing between a lost ledger
      // write and a second real refund.
      seedExecutable(scenario, {
        helperShare: 0.6,
        job: { payment_status: "released" },
        dispute: { execution_status: "failed" },
      });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_1", status: "paid", amount_cents: 5280, platform_fee_cents: 720, metadata: OWN_TRANSFER }],
      };
      scenario.reads.payment_refunds = { rows: [] };
      stripeMock.refunds.list.mockResolvedValue({
        data: [{ id: "re_orphan", amount: 4260, currency: "usd", metadata: { dispute_id: DISPUTE_ID } }],
      });

      const fn = await load();
      const body = await json(await invoke(fn));

      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(body.stripe_refund_id).toBe("re_orphan");
      expect(body.success).toBe(true);
      // The divergence we just proved is healed, so the next run answers from
      // the ledger rather than paying for another Stripe round-trip.
      expect(writeTo("payment_refunds", "insert")).toMatchObject({
        stripe_refund_id: "re_orphan",
        amount_cents: 4260,
        source: "dispute_split",
        metadata: { recovered_from_stripe: true },
      });
    });

    // Q1355 (3): a FAILED refund for this dispute moved no money; re-booking
    // it as the poster's leg closed the split with the poster never repaid.
    // @mutate supabase/functions/execute-dispute-split/index.ts |         (r: Stripe.Refund) => r?.metadata?.dispute_id === disputeId && r.status !== "failed" && r.status !== "canceled", |         (r: Stripe.Refund) => r?.metadata?.dispute_id === disputeId,
    it("never adopts a FAILED refund of this dispute as the settled leg (Q1355 (3))", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        job: { payment_status: "released" },
        dispute: { execution_status: "failed" },
      });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_1", status: "paid", amount_cents: 5280, platform_fee_cents: 720, metadata: OWN_TRANSFER }],
      };
      scenario.reads.payment_refunds = { rows: [] };
      stripeMock.refunds.list.mockResolvedValue({
        data: [{ id: "re_failed_orphan", amount: 4260, currency: "usd", status: "failed", metadata: { dispute_id: DISPUTE_ID } }],
      });
      const fn = await load();
      const body = await json(await invoke(fn));
      expect(body.stripe_refund_id).not.toBe("re_failed_orphan");
      expect(scenario.writes.some((w) => w.table === "payment_refunds" && JSON.stringify(w.payload).includes("re_failed_orphan"))).toBe(false);
    });

    it("fails closed when the prior-refund cross-check itself can't run", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        job: { payment_status: "released" },
        dispute: { execution_status: "failed" },
      });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_1", status: "paid", amount_cents: 5280, platform_fee_cents: 720, metadata: OWN_TRANSFER }],
      };
      stripeMock.refunds.list.mockRejectedValue(new Error("stripe down"));

      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect((await json(res)).error).toMatch(/could not verify prior refunds/i);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("treats a reversed transfer as settled — re-paying is an operator decision", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_rev", status: "reversed", metadata: OWN_TRANSFER }],
      };
      const fn = await load();
      await invoke(fn);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("mixed funding — a gift PLUS a card shortfall", () => {
    /**
     * The gap that let a real bug ship: every gift card test above forces
     * `stripe_payment_intent_id: null`, so `escrowValueCents = captured +
     * giftApplied` was never once exercised with BOTH terms non-zero — which
     * is the shape of a gift that didn't cover the whole job.
     *
     * $100 budget, $80 of it paid by a gift, the $20 shortfall (plus the $10
     * poster service fee) collected by card.
     */
    const SHORTFALL_CAPTURED = 3_000; // $20 shortfall + $10 service fee
    const MIXED_GIFT_APPLIED = 8_000; // $80 of the budget came from the gift

    function seedMixed(opts: Parameters<typeof seedExecutable>[1] = {}) {
      seedExecutable(scenario, {
        ...opts,
        job: { stripe_payment_intent_id: "pi_1", stripe_session_id: null, ...opts.job },
      });
      scenario.reads.gift_cards = { rows: [{ id: "gift-1", status: "redeemed" }] };
      scenario.rpc.restore_gift_card_for_job = (args: any) => {
        const bps = Number(args?.p_share_bps ?? 10_000);
        const restore = Math.floor((MIXED_GIFT_APPLIED * bps) / 10_000);
        return args?.p_dry_run
          ? { outcome: "would_restore", credit_id: "gift-1", applied_cents: MIXED_GIFT_APPLIED, restore_cents: restore }
          : { outcome: "restored", credit_id: "gift-new", parent_credit_id: "gift-1", recipient_id: "poster-1", applied_cents: MIXED_GIFT_APPLIED, restore_cents: restore };
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "succeeded",
        amount_received: SHORTFALL_CAPTURED,
        latest_charge: "ch_shortfall",
      });
    }

    it("never pins the helper transfer to the shortfall charge", async () => {
      // THE REGRESSION THIS FILE EXISTS TO CATCH. The helper's leg is scaled
      // off the whole $100 budget, but the charge behind a mixed job only
      // holds the $20 shortfall. Passing it as `source_transaction` asks
      // Stripe to move more than the source charge contains, so
      // `transfers.create` throws — permanently, because leg 1 returns before
      // the poster's refund and the gift restore ever run. A retry reproduces
      // it exactly and the escrow is stranded with the dispute unexecutable.
      seedMixed({ helperShare: 1, posterShare: 0 });
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(200);
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      const [params] = stripeMock.transfers.create.mock.calls[0];
      expect(params.source_transaction).toBeUndefined();
      // Still capped by what actually funded the escrow: $88 of a
      // $30 capture + $80 gift = $110 of escrow value.
      expect(params.amount).toBe(8_800);
    });

    it("keeps source_transaction on a pure-card job, where the charge IS the escrow", async () => {
      // The guard is withheld only when a gift contributed. Without this the
      // fix above could silently drop Stripe's server-side over-draw cap on
      // every ordinary dispute.
      seedExecutable(scenario, { helperShare: 1, posterShare: 0 });
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(200);
      const [params] = stripeMock.transfers.create.mock.calls[0];
      expect(params.source_transaction).toBe("ch_1");
    });

    it("refunds the poster from the card and the gift separately, never over-drawing either", async () => {
      seedMixed({ helperShare: 0, posterShare: 1 });
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(200);
      // Cash leg draws on the CAPTURE, not on escrow value — it can never try
      // to refund card money that was never charged.
      const [refundParams] = stripeMock.refunds.create.mock.calls[0];
      expect(refundParams.amount).toBeLessThanOrEqual(SHORTFALL_CAPTURED);
      // Gift leg comes back as credit, valued at the gift's applied amount.
      expect(body.gift_restored_cents).toBe(MIXED_GIFT_APPLIED);
      // And the two legs together never exceed what was held.
      expect(refundParams.amount + MIXED_GIFT_APPLIED).toBeLessThanOrEqual(
        SHORTFALL_CAPTURED + MIXED_GIFT_APPLIED,
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("a lost ledger write must not double-pay the Helpr", () => {
    /**
     * Stripe replays a reused idempotency key for only ~24h. The sequence
     * "transfer succeeded → `payout_transfers` insert failed → nobody retried
     * for a day" therefore had nothing left standing between it and a SECOND
     * real transfer. The refund leg already asked Stripe directly; the
     * transfer leg trusted the one record we know can be missing.
     */
    it("adopts a transfer Stripe already made for this dispute instead of making another", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        dispute: { execution_status: "failed" }, // a resume
      });
      scenario.reads.payout_transfers = { rows: [] }; // the ledger write was lost
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_already", metadata: { dispute_id: DISPUTE_ID } }],
      });

      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(200);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(body.stripe_transfer_id).toBe("tr_already");
    });

    it("stamps a RECOVERED transfer id on the dispute at once, even when the run then refuses (round-5 review, LOW-4)", async () => {
      seedExecutable(scenario, { helperShare: 0.6, dispute: { execution_status: "failed" } });
      scenario.reads.payout_transfers = { rows: [] };
      scenario.writeErrors.payout_transfers = { message: "heal refused" };
      stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_already", amount: 5280, metadata: { dispute_id: DISPUTE_ID } }] });
      scenario.rpc.claim_dispute_settlement = { verdict: "held_by_release" };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(writesTo("disputes").some((p) => p?.execution_transfer_id === "tr_already")).toBe(true);
    });

    it("falls back to the transfer id stamped on the dispute row, verified against Stripe", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        dispute: { execution_status: "failed", execution_transfer_id: "tr_stamped" },
      });
      scenario.reads.payout_transfers = { rows: [] };
      stripeMock.transfers.list.mockResolvedValue({ data: [] }); // group lookup finds nothing
      stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_stamped" });

      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(200);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("fails CLOSED when the prior-transfer history cannot be read", async () => {
      // An unverifiable history is exactly the case this check exists for, so
      // it must never fall through to "nothing was paid".
      seedExecutable(scenario, { helperShare: 0.6, dispute: { execution_status: "failed" } });
      scenario.reads.payout_transfers = { rows: [] };
      stripeMock.transfers.list.mockRejectedValue(new Error("stripe down"));

      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(502);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("does not run the transfer RECOVERY on a first attempt, where there is nothing of its own to find", async () => {
      seedExecutable(scenario, { helperShare: 0.6 }); // execution_status: null
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(200);
      // Exactly one list: the in-claim foreign-transfer check (6c), which runs
      // on every attempt. The resume recovery would be a second.
      expect(stripeMock.transfers.list).toHaveBeenCalledTimes(1);
      expect(stripeMock.transfers.retrieve).not.toHaveBeenCalled();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  // lh-money-escrow round 3, H3. The split read only its OWN idea of the legs:
  // `transferRows` counted ANY live payout_transfers row as its helper leg (a
  // Quick Release transfer included) and the refund read filtered
  // source='dispute_split'. So a split over an escrow another path had already
  // moved paid the poster's share on top of a full Helpr payout, or the
  // Helpr's share on top of a refund. It now reads every leg any path moved,
  // inside the settlement claim, and refuses and pages critical.
  describe("money another path already moved (round 3, H3)", () => {
    const foreignPage = () =>
      alerts().find((a) => a.title === "Dispute split refused — money already moved by another path") as
        | { severity?: string; message?: string }
        | undefined;

    it("refuses a RESUME over a Quick Release transfer — it is not this split's helper leg", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        job: { payment_status: "released" },
        dispute: { execution_status: "failed" },
      });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-qr", stripe_transfer_id: "tr_quick", status: "paid", amount_cents: 8800, platform_fee_cents: 1200, metadata: { source: "admin_release_dispute" } }],
      };
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);
      expect(res.status).toBe(409);
      expect(body.foreignMoney).toBeTruthy();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(foreignPage()?.severity).toBe("critical");
      expect(foreignPage()?.message).toMatch(/Do not Retry settlement until the ledger matches Stripe/);
      expect(writesTo("disputes").pop()).toMatchObject({ execution_status: "failed" });
    });

    it("refuses over a refund another path recorded (a Quick Refund / cancellation refund on the ledger)", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.reads.payment_refunds = {
        rows: [{ id: "pr-q", stripe_refund_id: "re_quick", source: "admin_refund_dispute", amount_cents: 10651, metadata: {} }],
      };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(foreignPage()).toBeTruthy();
    });

    it("refuses over a dispute_split refund that belongs to a DIFFERENT dispute on the same job", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.reads.payment_refunds = {
        rows: [{ id: "pr-o", stripe_refund_id: "re_other", source: "dispute_split", amount_cents: 4000, metadata: { dispute_id: "99999999-9999-4999-8999-999999999999" } }],
      };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("refuses when Stripe shows the charge refunded beyond this split's own refunds, with no ledger row at all", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "succeeded",
        amount_received: CAPTURED_CENTS,
        latest_charge: { id: "ch_1", amount_refunded: 10651, balance_transaction: { fee: STRIPE_COST_CENTS } },
      });
      stripeMock.refunds.list.mockResolvedValue({
        data: [{ id: "re_ghost", amount: 10651, status: "succeeded", metadata: {} }],
      });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(foreignPage()).toBeTruthy();
    });

    it("refuses over a transfer at Stripe in the job's group that is not this dispute's and has no ledger row", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_ghost", amount: 8800, amount_reversed: 0, metadata: { job_id: "job-1", initiated_by: "admin" } }],
      });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(foreignPage()).toBeTruthy();
    });

    it("control: this split's OWN refund at Stripe is not foreign money — the resume finishes", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        job: { payment_status: "released" },
        dispute: { execution_status: "failed" },
      });
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_1", status: "paid", amount_cents: 5280, platform_fee_cents: 720, metadata: OWN_TRANSFER }],
      };
      scenario.reads.payment_refunds = {
        rows: [{ id: "pr-1", stripe_refund_id: "re_1", source: "dispute_split", amount_cents: 4260, metadata: OWN_REFUND }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "succeeded",
        amount_received: CAPTURED_CENTS,
        latest_charge: { id: "ch_1", amount_refunded: 4260, balance_transaction: { fee: STRIPE_COST_CENTS } },
      });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(200);
      expect(foreignPage()).toBeUndefined();
    });

    it("fails CLOSED when the in-claim ledger read fails: nothing moves", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.reads.payment_refunds = { error: { message: "read blew up" } };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });
  });

  // Round-4 reviews: the dispute row itself is re-judged under the claim.
  describe("the dispute is re-read under the claim (round 5)", () => {
    it("the execution claim (step 6) is pinned to the decided_at it read", async () => {
      seedExecutable(scenario, { helperShare: 0.6, dispute: { decided_at: "2026-09-14T10:00:00Z" } });
      const fn = await load();
      await invoke(fn);
      const claimWrite = writeRecords("disputes").find((w) => (w.payload as { execution_status?: string }).execution_status === "executing")!;
      expect(claimWrite.filters).toEqual(expect.arrayContaining([
        { op: "eq", column: "status", value: "decided" },
        { op: "eq", column: "decided_at", value: "2026-09-14T10:00:00Z" },
      ]));
    });

    // Q1251: a sandbox Connect account under the live key was a 502 "retry"
    // that marked the dispute failed as if Stripe were down.
    it("an unusable Connect account answers 409, moves nothing, and names the fix on the dispute (Q1251)", async () => {
      seedExecutable(scenario);
      stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(new Error("The account acct_helper was a test account created with a testmode key, and therefore can only be used with testmode keys."), { type: "StripeInvalidRequestError", statusCode: 400 }));
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await json(res)).code).toBe("connect_account_unusable");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const failure = writeRecords("disputes").filter((w) => (w.payload as { execution_status?: string }).execution_status === "failed").pop();
      expect(JSON.stringify(failure?.payload)).toContain("must be set up again");
    });

    // Q1355 (3): inside the key's ~24h window Stripe replays the original
    // refund, including one that has since FAILED: never booked as done.
    // @mutate supabase/functions/execute-dispute-split/index.ts |     if (refund.status === "failed" \|\| refund.status === "canceled") { |     if (false) {
    it("a replayed refund that is 'failed' at Stripe is not booked and the split does not close (Q1355 (3))", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_replayed", amount: 4000, status: "failed", failure_reason: "expired_or_canceled_card" });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect(JSON.stringify(await json(res))).toMatch(/NOT repaid/);
      expect(scenario.writes.some((w) => w.table === "payment_refunds" && (w.op === "insert" || (w.op as string) === "upsert"))).toBe(false);
    });

    it("markFailed only ever writes a DECIDED row — never a superseded or re-opened one", async () => {
      seedExecutable(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_helper", payouts_enabled: false, charges_enabled: true });
      const fn = await load();
      await invoke(fn);
      const failure = writeRecords("disputes").filter((w) => (w.payload as { execution_status?: string }).execution_status === "failed").pop()!;
      expect(failure.filters).toEqual(expect.arrayContaining([{ op: "eq", column: "status", value: "decided" }]));
    });

    it("refuses and moves nothing when the dispute was superseded between the read and the claim", async () => {
      seedExecutable(scenario, { helperShare: 0.6, dispute: { decided_at: "2026-09-14T10:00:00Z" } });
      scenario.rpc.claim_dispute_settlement = () => {
        // rpc_supersede_dispute_decision committed while this run was past step 6.
        scenario.reads.disputes.rows![0] = { ...scenario.reads.disputes.rows![0], status: "superseded" };
        return { verdict: "claimed", token: "tok-rr" };
      };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim")).toEqual([
        expect.objectContaining({ args: { _job_id: "job-1", _token: "tok-rr" } }),
      ]);
    });

    // Q1764: an admin's Clear test-mode records (Q1732) that commits while a
    // split is starting. The marker it writes is what its button reads to
    // re-open the dispute, so no split may claim the cleared decision, and no
    // refusal may overwrite the marker.
    // @mutate supabase/functions/execute-dispute-split/index.ts |       String(nowDispute.execution_error ?? "").startsWith(TEST_MODE_CLEARED_MARKER); |       false;
    // @mutate supabase/functions/execute-dispute-split/index.ts |       .or(NOT_TEST_MODE_CLEARED)\n      .select("id");\n    if (error) { |       .select("id");\n    if (error) {
    // @mutate supabase/functions/execute-dispute-split/index.ts |     .or(NOT_TEST_MODE_CLEARED)\n    .select("id");\n  if (claimErr) { |     .select("id");\n  if (claimErr) {
    // @mutate supabase/functions/execute-dispute-split/index.ts | const NOT_TEST_MODE_CLEARED = `execution_error.is.null,execution_error.not.like."${TEST_MODE_CLEARED_MARKER}*"`; | const NOT_TEST_MODE_CLEARED = `execution_error.is.null`;
    const CLEARED_WORDS = "this decision's Stripe test-mode records were cleared, so it cannot be settled; press Clear test-mode records and re-open to re-open the dispute";
    const CLEARED_GUARD = { op: "or", column: "", value: 'execution_error.is.null,execution_error.not.like."test-mode records cleared by an admin*"' };
    it("Q1764: test-mode records cleared after step 1 are seen under the claim: no split, the claim handed back, the marker never overwritten", async () => {
      seedExecutable(scenario, { helperShare: 0.6, dispute: { decided_at: "2026-09-14T10:00:00Z", execution_status: "failed", execution_error: "this escrow was paid in Stripe test mode" } });
      scenario.rpc.claim_dispute_settlement = () => {
        // clear_test_mode_dispute_ledger committed between step 1 and the claim
        // (a fresh object: the run's step-1 copy keeps what it read).
        scenario.reads.disputes.rows![0] = {
          ...scenario.reads.disputes.rows![0],
          execution_error: "test-mode records cleared by an admin (checked at Stripe): paid before go-live",
        };
        return { verdict: "claimed", token: "tok-q1764" };
      };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim")).toEqual([
        expect.objectContaining({ args: { _job_id: "job-1", _token: "tok-q1764" } }),
      ]);
      // Every failure stamp is scoped away from a row carrying the marker.
      const failures = writeRecords("disputes").filter((w) => (w.payload as { execution_status?: string }).execution_status === "failed");
      expect(failures.length).toBeGreaterThan(0);
      for (const f of failures) expect(f.filters).toEqual(expect.arrayContaining([CLEARED_GUARD]));
      // Q1911: the admin is told it was the clear, never "superseded, re-decided or already executed".
      expect((await json(res)).error).toBe(CLEARED_WORDS);
    });

    // Q1911: the clear commits between step 1 and the step-6 claim, so the claim's NOT_TEST_MODE_CLEARED filter is
    // what refuses it. The admin gets the clear's words, not "may have already settled", and the marker is untouched.
    // @mutate supabase/functions/execute-dispute-split/index.ts |     if (String(after?.execution_error ?? "").startsWith(TEST_MODE_CLEARED_MARKER)) { |     if (false) {
    // @mutate supabase/functions/execute-dispute-split/index.ts |           error: cleared\n            ? TEST_MODE_CLEARED_REFUSAL | error: false\n            ? TEST_MODE_CLEARED_REFUSAL
    it("Q1911: a split that loses the step-6 claim to Clear test-mode records says the decision was cleared", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.writeOverrides = [{
        table: "disputes",
        op: "update",
        when: (payload) => {
          if (payload.execution_status !== "executing") return false;
          // clear_test_mode_dispute_ledger committed between step 1 and this claim (a fresh object: step 1 keeps its copy).
          scenario.reads.disputes.rows![0] = {
            ...scenario.reads.disputes.rows![0],
            execution_error: "test-mode records cleared by an admin (checked at Stripe): paid before go-live",
          };
          return true;
        },
        rows: [],
      }];
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await json(res)).error).toBe(CLEARED_WORDS);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      // Plain refusal: no failure stamp over the marker.
      expect(writesTo("disputes").filter((p) => p?.execution_status === "failed")).toHaveLength(0);
    });

    it("Q1911: an empty step-6 claim with no clear still says it may have settled", async () => {
      seedExecutable(scenario);
      scenario.writeSelectRows.disputes = [];
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/no longer executable/i);
    });

    it("Q1764: the execution claim (step 6) never claims a decision whose test-mode records were cleared", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      const fn = await load();
      await invoke(fn);
      const claimWrite = writeRecords("disputes").find((w) => (w.payload as { execution_status?: string }).execution_status === "executing")!;
      expect(claimWrite.filters).toEqual(expect.arrayContaining([CLEARED_GUARD]));
    });

    it("Q1764: a refusal before the claim (markFailed) is scoped away from the cleared marker too", async () => {
      seedExecutable(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_helper", payouts_enabled: false, charges_enabled: true });
      const fn = await load();
      await invoke(fn);
      const failure = writeRecords("disputes").filter((w) => (w.payload as { execution_status?: string }).execution_status === "failed").pop()!;
      expect(failure.filters).toEqual(expect.arrayContaining([CLEARED_GUARD]));
    });

    it("refuses when the decision changed under the claim (a different decided_at)", async () => {
      seedExecutable(scenario, { helperShare: 0.6, dispute: { decided_at: "2026-09-14T10:00:00Z" } });
      scenario.rpc.claim_dispute_settlement = () => {
        // A fresh object: the mock hands rows out by reference, and the run's
        // step-1 copy must keep the decided_at it read.
        scenario.reads.disputes.rows![0] = { ...scenario.reads.disputes.rows![0], decided_at: "2026-09-14T11:00:00Z" };
        return { verdict: "claimed", token: "tok-rd" };
      };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });

  // lh-money-escrow round 3, M2 + M3: the settlement claim's two remaining holes.
  describe("settlement claim hand-off (round 3, M2 / M3)", () => {
    it("a joined split (another split run holds the claim) gets 409 and moves no money", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.rpc.claim_dispute_settlement = { verdict: "joined" };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(409);
      expect((await json(res)).inProgress).toBe(true);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      // The running split owns the dispute row; the joiner must not relabel it failed.
      expect(writesTo("disputes").filter((p) => p?.execution_status === "failed")).toHaveLength(0);
    });

    it("a joined retry of a FAILED split writes it back to failed and says when a retry will work (round-5 review, LOW-3)", async () => {
      seedExecutable(scenario, { helperShare: 0.6, dispute: { execution_status: "failed", execution_error: "refund failed: stripe down" } });
      scenario.rpc.claim_dispute_settlement = { verdict: "joined", claimed_at: "2026-09-14T20:00:00Z", expires_at: "2026-09-14T20:10:00Z" };
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);
      expect(res.status).toBe(409);
      expect(body.retryAfter).toBe("2026-09-14T20:10:00Z");
      expect(String(body.error)).toMatch(/retry/i);
      expect(writesTo("disputes").pop()).toMatchObject({ execution_status: "failed", execution_error: "refund failed: stripe down" });
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("stamps the claim by token before each Stripe money call", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-split" };
      const at: Record<string, number> = {};
      stripeMock.transfers.create.mockImplementation(async () => {
        at.transfer = scenario.rpcCalls!.length;
        return { id: "tr_1", transfer_group: "job_job-1" };
      });
      stripeMock.refunds.create.mockImplementation(async (params: any) => {
        at.refund = scenario.rpcCalls!.length;
        return { id: "re_1", amount: params.amount, currency: "usd" };
      });
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(200);
      const calls = scenario.rpcCalls!;
      expect(calls[at.transfer - 1]).toMatchObject({ name: "stamp_dispute_settlement_claim", args: { _job_id: "job-1", _token: "tok-split" } });
      expect(calls[at.refund - 1]).toMatchObject({ name: "stamp_dispute_settlement_claim", args: { _job_id: "job-1", _token: "tok-split" } });
    });

    it("moves NO money when the stamp does not land", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.rpc.stamp_dispute_settlement_claim = false;
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("KEEPS the claim when the Stripe transfer fails ambiguously — the leg may exist with no trace (round 5, MEDIUM-1)", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.transfers.create.mockRejectedValueOnce(Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }));
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
      // Still recorded as failed (re-claimable by a split retry, which takes its own claim over).
      expect(writesTo("disputes").pop()).toMatchObject({ execution_status: "failed" });
    });

    // FTU-0805: a split tried in whole dollars before the deploy and in exact
    // cents after it is the same key with another amount.
    const keyUsed = () => Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters"), { type: "StripeIdempotencyError", statusCode: 400 });
    const transferCalls = () => stripeMock.transfers.create.mock.calls as unknown as Array<[{ amount: number }, { idempotencyKey: string }]>;

    // @mutate supabase/functions/execute-dispute-split/index.ts | if (key !== transferKey \|\| !isKeyUsedForAnotherRequest(refused)) throw refused; | throw refused;
    it("a key Stripe already used for another amount, with no earlier transfer: pays once under a key naming the amount (FTU-0805)", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.transfers.create.mockRejectedValueOnce(keyUsed());
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(200);
      expect(transferCalls()).toHaveLength(2);
      const [first, second] = transferCalls();
      expect(second[0]).toEqual(first[0]);
      expect(second[1].idempotencyKey).toBe(`${first[1].idempotencyKey}-a${first[0].amount}`);
      expect(scenario.writes!.filter((w) => w.table === "payout_transfers" && w.op === "insert")).toHaveLength(1);
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | if (key !== transferKey \|\| !isKeyUsedForAnotherRequest(refused)) throw refused; | if (!isKeyUsedForAnotherRequest(refused)) throw refused;
    it("a second refusal under the new key stops there: two tries, claim kept (FTU-0805)", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.transfers.create.mockRejectedValueOnce(keyUsed()).mockRejectedValueOnce(keyUsed());
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(502);
      expect(transferCalls()).toHaveLength(2);
      expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | if (!earlier \|\| earlier.has_more \|\| earlier.data.some(carriesThisSplit)) throw refused; | if (!earlier) throw refused;
    // @mutate supabase/functions/execute-dispute-split/index.ts | limit: 100 }).catch(() => null); | limit: 100 }).catch(() => ({ data: [] as Stripe.Transfer[], has_more: false }));
    it("the same error sends nothing more when the earlier transfer exists, the list is cut off or unreadable, or the key is in use now", async () => {
      const cases: Array<[string, () => void]> = [
        ["exists", () => stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_old", amount: 100, metadata: { dispute_id: DISPUTE_ID } }], has_more: false })],
        ["cut off", () => stripeMock.transfers.list.mockResolvedValue({ data: [], has_more: true })],
        ["unreadable", () => stripeMock.transfers.list.mockResolvedValueOnce({ data: [] }).mockRejectedValue(Object.assign(new Error("no access"), { type: "StripePermissionError" }))],
        ["in use", () => stripeMock.transfers.list.mockResolvedValue({ data: [], has_more: false })],
      ];
      for (const [name, arrange] of cases) {
        resetSupabaseMock(); resetStripeMock(); resetSharedMocks();
        seedExecutable(scenario, { helperShare: 0.6 });
        arrange();
        stripeMock.transfers.create.mockRejectedValueOnce(
          name === "in use" ? Object.assign(new Error("in progress"), { type: "StripeIdempotencyError", statusCode: 409, code: "idempotency_key_in_use" }) : keyUsed(),
        );
        const fn = await load();
        const res = await invoke(fn);
        expect(res.status, name).toBe(502);
        expect(transferCalls(), name).toHaveLength(1);
        expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim"), name).toBe(false);
      }
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | earlier.data.some(carriesThisSplit)) throw refused; | earlier.data.some((t: Stripe.Transfer) => t.metadata?.dispute_id === disputeId)) throw refused;
    it("the same error pays once under a new key when the only earlier transfer was fully taken back", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_old", amount: 100, amount_reversed: 100, metadata: { dispute_id: DISPUTE_ID } }], has_more: false });
      stripeMock.transfers.create.mockRejectedValueOnce(keyUsed());
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(200);
      expect(transferCalls()).toHaveLength(2);
      const keys = stripeMock.transfers.create.mock.calls.map((c: unknown[]) => (c[1] as { idempotencyKey: string }).idempotencyKey);
      expect(keys[1]).not.toBe(keys[0]);
      expect(keys[1].startsWith(`${keys[0]}-a`)).toBe(true);
    });

    it("gives the claim back when Stripe DEFINITELY refused the transfer (round 5, MEDIUM-1)", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      stripeMock.transfers.create.mockRejectedValueOnce(Object.assign(new Error("insufficient funds"), { type: "StripeInvalidRequestError" }));
      const fn = await load();
      await invoke(fn);
      expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(true);
    });

    it("KEEPS the claim when the Stripe refund fails ambiguously, and on an idempotency error (round 5, MEDIUM-1)", async () => {
      for (const type of ["StripeAPIError", "StripeIdempotencyError"]) {
        resetSupabaseMock(); resetStripeMock(); resetSharedMocks();
        seedExecutable(scenario, { helperShare: 0.6 });
        stripeMock.refunds.create.mockRejectedValueOnce(Object.assign(new Error("stripe 500"), { type }));
        const fn = await load();
        const res = await invoke(fn);
        expect(res.status).toBe(502);
        expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
      }
    });

    it("retries a failed claim release once", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.rpcErrors = { release_dispute_settlement_claim: { message: "connection reset", code: "08006" } };
      const fn = await load();
      const res = await invoke(fn);
      expect(res.status).toBe(200);
      expect(scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim")).toHaveLength(2);
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  describe("post-movement failures are loud", () => {
    it("alerts and 500s when money moved but the job state did not flip", async () => {
      seedExecutable(scenario, { helperShare: 0.6 });
      scenario.writeSelectRows.jobs = []; // the state precondition matched nothing
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(500);
      expect(body.error).toMatch(/job status update failed/i);
      expect(body.stripe_transfer_id).toBe("tr_1");
      expect(alerts().some((a) => /job state did not flip/i.test(a.title ?? ""))).toBe(true);
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  // Q891: a Stripe id minted under the TEST key, read under the LIVE key.
  // Stripe answers 404 resource_missing "a similar object exists in test mode".
  // No real money is behind it: never a 500/502, never a page, never money
  // recorded as moved — one structured log line, and every OTHER error still
  // fails closed.
  describe("a test-mode Stripe id read under the live key (Q891)", () => {
    let cap: ReturnType<typeof captureTestModeSkips>;
    beforeEach(() => {
      cap = captureTestModeSkips();
    });
    afterEach(() => cap.restore());

    const noLedgerWrites = () => {
      expect(scenario.writes.filter((w) => w.table === "payout_transfers")).toHaveLength(0);
      expect(scenario.writes.filter((w) => w.table === "payment_refunds")).toHaveLength(0);
      expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
    };

    // @mutate supabase/functions/execute-dispute-split/index.ts | logTestObjectUnderLiveKey("execute-dispute-split", { job_id: job.id, dispute_id: disputeId, object: "checkout.session", id: job.stripe_session_id }); | throw e;
    it("a test-mode checkout session refuses 409: logged, nothing moved", async () => {
      seedExecutable(scenario, { job: { stripe_payment_intent_id: null, stripe_session_id: "cs_test_old" } });
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(testModeUnderLiveKey("checkout.session", "cs_test_old"));
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.error).toMatch(/test mode/i);
      expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      noLedgerWrites();
      expect(alerts()).toHaveLength(0);
      expect(cap.lines()).toEqual([
        expect.objectContaining({
          event: "stripe_test_object_under_live_key",
          fn: "execute-dispute-split",
          object: "checkout.session",
          id: "cs_test_old",
          dispute_id: DISPUTE_ID,
        }),
      ]);
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts |         return await refuse(\n          { error: "this job's checkout ran in Stripe test mode |         if (false) return await refuse(\n          { error: "this job's checkout ran in Stripe test mode
    it("a gift-applied job whose checkout is a test-mode session refuses 409, never a gift-only split (Q891 S1)", async () => {
      seedGiftFunded(scenario, { job: { stripe_session_id: "cs_test_old" } });
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(testModeUnderLiveKey("checkout.session", "cs_test_old"));
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      noLedgerWrites();
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | return await refuse({ error: "could not read the checkout session — retry" }, 502); | void 0;
    it("a gift-applied job whose checkout session cannot be read fails closed with 502, never a gift-only split (Q891 R1)", async () => {
      seedGiftFunded(scenario, { job: { stripe_session_id: "cs_live_1" } });
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(
        Object.assign(new Error("An unknown error occurred"), { type: "StripeAPIError", statusCode: 500 }),
      );
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(502);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      noLedgerWrites();
      expect(cap.lines()).toEqual([]);
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | logTestObjectUnderLiveKey("execute-dispute-split", { job_id: job.id, dispute_id: disputeId, object: "payment_intent", id: paymentIntentId }); | throw e;
    it("a test-mode PaymentIntent refuses the split with 409 — no 502, no transfer, no refund, no ledger row", async () => {
      seedExecutable(scenario, { job: { stripe_payment_intent_id: "pi_test_old" } });
      stripeMock.paymentIntents.retrieve.mockRejectedValue(testModeUnderLiveKey("payment_intent", "pi_test_old"));
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.error).toMatch(/test mode/i);
      expect(body.error).toMatch(/No money was moved/);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      noLedgerWrites();
      expect(alerts()).toHaveLength(0);
      expect(cap.lines()).toEqual([
        expect.objectContaining({
          event: "stripe_test_object_under_live_key",
          fn: "execute-dispute-split",
          object: "payment_intent",
          id: "pi_test_old",
          dispute_id: DISPUTE_ID,
        }),
      ]);
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | return await refuse({ error: "could not verify the escrow charge — retry" }, 502); | return await refuse({ error: "x" }, 409);
    it("control: any OTHER PaymentIntent read failure still fails closed with 502 and no log line", async () => {
      seedExecutable(scenario);
      stripeMock.paymentIntents.retrieve.mockRejectedValue(
        Object.assign(new Error("An unknown error occurred"), { type: "StripeAPIError", statusCode: 500 }),
      );
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(502);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(cap.lines()).toEqual([]);
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | return await refuse(\n            { error: "a prior execution ran in Stripe test mode; nothing moved now, decide by hand (an admin clears the checked stamps with rpc_clear_test_mode_dispute_stamp and, for a refund stamp, rpc_clear_test_mode_dispute_refund_stamp, then supersedes; when the books already record a test-mode refund or transfer, the admin presses Clear test-mode records and re-open)" },\n            409,\n          ); | void 0;
    it("a test-mode stamped transfer on a resume refuses 409 and moves nothing: a person decides (Q891 review)", async () => {
      // The stamp names a transfer minted under the test key. That run moved no
      // real money, but a fresh live transfer could pay a leg already settled
      // another way, so the function stops and says why.
      seedExecutable(scenario, {
        helperShare: 0.6,
        dispute: { execution_status: "failed", execution_transfer_id: "tr_test_old" },
      });
      scenario.reads.payout_transfers = { rows: [] };
      stripeMock.transfers.list.mockResolvedValue({ data: [] });
      stripeMock.transfers.retrieve.mockRejectedValue(testModeUnderLiveKey("transfer", "tr_test_old"));
      const fn = await load();
      const res = await invoke(fn);
      const body = await json(res);

      expect(res.status).toBe(409);
      expect(body.error).toMatch(/test mode/);
      expect(stripeMock.transfers.retrieve).toHaveBeenCalledWith("tr_test_old");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(writesTo("disputes").some((p) => p?.execution_transfer_id === "tr_test_old")).toBe(false);
      expect(cap.lines()).toEqual([
        expect.objectContaining({
          event: "stripe_test_object_under_live_key",
          fn: "execute-dispute-split",
          object: "transfer",
          id: "tr_test_old",
          dispute_id: DISPUTE_ID,
        }),
      ]);
    });

    // @mutate supabase/functions/execute-dispute-split/index.ts | e,\n          );\n          return await refuse({ error: "could not verify prior transfers — retry" }, 502); | e,\n          );
    it("control: any OTHER stamped-transfer read failure still fails closed with 502 and moves nothing", async () => {
      seedExecutable(scenario, {
        helperShare: 0.6,
        dispute: { execution_status: "failed", execution_transfer_id: "tr_stamped" },
      });
      scenario.reads.payout_transfers = { rows: [] };
      stripeMock.transfers.list.mockResolvedValue({ data: [] });
      stripeMock.transfers.retrieve.mockRejectedValue(
        Object.assign(new Error("An unknown error occurred"), { type: "StripeAPIError", statusCode: 500 }),
      );
      const fn = await load();
      const res = await invoke(fn);

      expect(res.status).toBe(502);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(cap.lines()).toEqual([]);
    });
  });
});

// Proof this guard can fail (scripts/vacuity). Without the admin-role check any
// signed-in user could split a disputed job's escrow.
// @mutate supabase/functions/execute-dispute-split/index.ts | if (!hasAdmin) throw new Error("admin role required"); |

// Q2082 (b), owner 2026-10-18 ("J4"): a card fee the Helpr owes from a
// Helpr-at-fault refund comes out of the split's Helpr leg too, under the same
// per-job payout_ref as release-payout (_shared/helprFaultFee.ts).
// @mutate supabase/functions/execute-dispute-split/index.ts |           amount: helperTransferCents, |           amount: helperCents,
// @mutate supabase/functions/execute-dispute-split/index.ts |      return json({ error: "could not read the Helpr's card-fee debt — nothing was moved, retry" }, 500); |      console.error("ignored");
// @mutate supabase/functions/execute-dispute-split/index.ts |      if (isDefiniteStripeRefusal(err)) await restoreHelprFault(); |      if (isDefiniteStripeRefusal(err)) console.error("no restore");
// @mutate supabase/functions/execute-dispute-split/index.ts |        ...payoutWithheldMetadata(unroundedHelperCents, 0, helperTransferCents, helprFaultFeeCents), |        ...payoutWithheldMetadata(unroundedHelperCents, 0, helperTransferCents),
describe("execute-dispute-split: a Helpr-fault card fee comes out of the Helpr leg (Q2082 (b))", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });
  afterEach(() => {
    resetEnv();
  });
  const takes = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "take_helpr_fault_fee");
  const restores = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "restore_helpr_fault_fee");

  it("no debt: the leg is untouched (5280)", async () => {
    seedExecutable(scenario, { helperShare: 0.6 });
    const fn = await load();
    await invoke(fn);
    expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(5280);
    expect(takes()).toHaveLength(1);
  });

  // Q2165 (owner 2026-10-19): the leg less the debt in EXACT cents.
  // @mutate supabase/functions/execute-dispute-split/index.ts |     const helperTransferCents = roundPayoutDownCents(unroundedHelperCents) - helprFaultFeeCents; |     const helperTransferCents = roundPayoutDownCents(unroundedHelperCents);
  it("withholds the debt (capped so $1 stays) in exact cents from the leg, records it as its own line", async () => {
    seedExecutable(scenario, { helperShare: 0.6 });
    scenario.rpc.take_helpr_fault_fee = 369;
    const fn = await load();
    const res = await invoke(fn);
    expect(res.status).toBe(200);
    // $60 share less 12% = 5280; the cap keeps $1: 5180.
    expect(takes()[0].args).toEqual({ p_helper_id: "helper-1", p_payout_ref: "job_payout_job-1", p_max_cents: 5180 });
    // 5280 - 369 = 4911: exactly what is booked is withheld.
    expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(4911);
    const row = writeTo("payout_transfers");
    expect(row.amount_cents).toBe(4911);
    expect(row.metadata).toEqual(expect.objectContaining({ helpr_fault_fee_cents: 369, rounding_remainder_cents: 0 }));
    const note = (scenario.writes ?? []).find((w) => w.table === "notifications" && JSON.stringify(w.payload).includes("your share was sent"));
    expect(JSON.stringify(note?.payload)).toContain("$49.11, is on its way");
    // Q2167: the Helpr is told the card fee came off this share.
    expect(String((note?.payload as { message?: string })?.message)).toContain(
      "is on its way to your bank ($3.69 owed from a job you were ruled at fault on deducted).",
    );
  });

  // Q2167 (lh-money-escrow@b1730c932#7): the split's pay notice names a Helpr-fault card fee, on a
  // first attempt (this run's take) and on a resume (the settled ledger row's metadata).
  // @mutate supabase/functions/execute-dispute-split/index.ts |     movedHelprFaultFeeCents = helprFaultFeeCents; |     movedHelprFaultFeeCents = 0;
  // @mutate supabase/functions/execute-dispute-split/index.ts | let movedHelprFaultFeeCents = settledTransfer ? ledgerHelprFaultFeeCents(settledTransfer.metadata) : 0; | let movedHelprFaultFeeCents = 0;
  // @mutate supabase/functions/execute-dispute-split/index.ts | is on its way to your bank${faultNote}.${READ_OUR_DECISION}`, | is on its way to your bank.${READ_OUR_DECISION}`,
  it("no debt: the pay notice carries no fee clause (Q2167)", async () => {
    seedExecutable(scenario, { helperShare: 0.6 });
    const fn = await load();
    await invoke(fn);
    const note = (scenario.writes ?? []).find((w) => w.table === "notifications" && JSON.stringify(w.payload).includes("your share was sent"));
    expect(String((note?.payload as { message?: string })?.message)).toContain("is on its way to your bank.");
    expect(String((note?.payload as { message?: string })?.message)).not.toContain("ruled at fault");
  });

  it("a resume names the fee the settled leg's ledger row kept back (Q2167)", async () => {
    seedExecutable(scenario, {
      helperShare: 0.6,
      dispute: { execution_status: "failed", execution_transfer_id: "tr_prev" },
    });
    scenario.reads.payout_transfers = {
      rows: [{ id: "pt-1", stripe_transfer_id: "tr_prev", status: "paid", amount_cents: 4911, metadata: { ...OWN_TRANSFER, helpr_fault_fee_cents: 369 } }],
    };
    const fn = await load();
    const res = await invoke(fn);
    expect(res.status).toBe(200);
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    const note = (scenario.writes ?? []).find((w) => w.table === "notifications" && JSON.stringify(w.payload).includes("your share was sent"));
    expect(String((note?.payload as { message?: string })?.message)).toContain(
      "$49.11, is on its way to your bank ($3.69 owed from a job you were ruled at fault on deducted).",
    );
  });

  it("an unreadable debt moves nothing (fails closed)", async () => {
    seedExecutable(scenario, { helperShare: 0.6 });
    scenario.rpcErrors = { take_helpr_fault_fee: { message: "connection reset" } };
    const fn = await load();
    const res = await invoke(fn);
    expect(res.status).toBe(500);
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });

  // lh-money-escrow re-review of b1730c932 #1: a transfer Stripe already made
  // (its ledger write was lost) is healed at the amount STRIPE shows; the
  // recovery never takes new debt (it would book debt billed since as
  // collected while withholding none of it).
  // @mutate supabase/functions/execute-dispute-split/index.ts |       const recoveredCents = recoveredStripeCents ?? helperCents; |       const recoveredCents = helperCents;
  it("a recovered transfer is healed at Stripe's amount and takes no new debt", async () => {
    seedExecutable(scenario, { helperShare: 0.6, dispute: { execution_status: "failed" } });
    scenario.reads.payout_transfers = { rows: [] };
    scenario.rpc.take_helpr_fault_fee = 175;
    stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_already", amount: 5000, metadata: { dispute_id: DISPUTE_ID } }] });
    const fn = await load();
    const res = await invoke(fn);
    expect(res.status).toBe(200);
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(takes()).toHaveLength(0);
    expect(writeTo("payout_transfers").amount_cents).toBe(5000);
  });

  it("a definite Stripe refusal gives the withheld debt back", async () => {
    seedExecutable(scenario, { helperShare: 0.6 });
    scenario.rpc.take_helpr_fault_fee = 369;
    stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("No such destination"), { type: "StripeInvalidRequestError" }));
    const fn = await load();
    const res = await invoke(fn);
    expect(res.status).toBe(502);
    expect(restores()).toHaveLength(1);
    expect(restores()[0].args).toEqual({ p_helper_id: "helper-1", p_job_id: "job-1" });
  });
});
