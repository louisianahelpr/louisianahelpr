// @mutate supabase/functions/void-cancelled-payments/index.ts |       if (quoteUnhireableFullRefund) noShowFullRefund = true; |       if (false) noShowFullRefund = true;
// @mutate supabase/functions/void-cancelled-payments/index.ts | quoteUnhireableFullRefund = quAt != null && job.cancelled_at != null && Date.parse(quAt) >= Date.parse(job.cancelled_at); | quoteUnhireableFullRefund = quAt != null;
// @mutate supabase/functions/void-cancelled-payments/index.ts |       if (job.is_group_job !== true && job.helper_confirmed_at == null) {\n        const { data: quRow | if (job.helper_confirmed_at == null) {\n        const { data: quRow
// @mutate supabase/functions/void-cancelled-payments/index.ts |         if (quErr && !quNotDeployed) { |         if (false) {
// @mutate supabase/functions/void-cancelled-payments/index.ts |                 extra: quoteUnhireableFullRefund ? QUOTE_UNHIREABLE_REFUND_LINE : null, |                 extra: null,
/**
 * Owner 12-09 ~3:45 PM ("Full refund"): a paid quote job cancelled because its quoter could never be hired
 * (quote_job_funded_hires_quoter, Q2116) is refunded IN FULL by void-cancelled-payments: the card fee, a first job's
 * $2 setup fee and the tax on them come back; the business absorbs Stripe's fee. Keyed on the server-owned marker
 * jobs.quote_unhireable_cancelled_at (20261209211846). An ordinary cancel keeps its fees (control); a failed marker
 * read moves no money; before the column exists (42703) the job settles on today's rule.
 * Against the REAL function source, with void-cancelled-payments.noShowFullRefund.test.ts's harness and job.
 * DB side (the marker, its lock, the notice): src/test/pglite/quoteHireFailsRefunds.pglite.mjs.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock, PAYABLE_CONNECT_ACCOUNT } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const CRON_SECRET = "cron-secret-f272";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_f272",
    CRON_SECRET,
  });
  return loadEdgeFunction("void-cancelled-payments");
}
const cronReq = () =>
  new Request("https://x/functions/v1/void-cancelled-payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });

const STRIPE_FEE = 668;

/**
 * A $200 job paid $200 + a $20 card-cost fee line + the $2 first-job setup fee ($222.00 captured), its Helpr
 * reported as a no-show (the reopen cleared helper_id and helper_confirmed_at), cancelled by auto-expire-jobs.
 */
type ReadErr = { message: string; code?: string };
function seed(opts: {
  /** jobs.quote_unhireable_cancelled_at as the marker read returns it, or that read's error. */
  marker: { at?: string | null; error?: ReadErr };
  confirmedHelper?: boolean;
  crew?: boolean;
}) {
  scenario.reads.jobs = {
    selectOverrides: [
      {
        includes: "cancellation_fee",
        result: {
          rows: [{
            id: "job-f272",
            title: "Mow and Weed Eat",
            stripe_session_id: null,
            stripe_payment_intent_id: "pi_f272",
            budget: 200,
            customer_fee_amount: 20,
            onboarding_fee_amount: 2,
            cancellation_fee: 0,
            date_needed: "2024-06-25",
            start_time: "09:00:00",
            // Days before the start: an ordinary cancel owes no late fee, so only the fee rule differs.
            cancelled_at: "2024-06-20T05:00:00Z",
            helper_id: opts.confirmedHelper ? "helper-2" : null,
            helper_confirmed_at: opts.confirmedHelper ? "2024-06-19T12:00:00Z" : null,
            customer_id: "poster-1",
            helper_fee_percent: 10,
            is_group_job: opts.crew === true,
            helpers_needed: 1,
          }],
        },
      },
      {
        includes: "quote_unhireable_cancelled_at",
        result: opts.marker.error ? { rows: [], error: opts.marker.error } : { rows: [{ quote_unhireable_cancelled_at: opts.marker.at ?? null }] },
      },
      { includes: "no_show_reported_at", result: { rows: [{ no_show_reported_at: null }] } },
    ],
    rows: [],
  };
  scenario.reads.user_violations = { rows: [] };
  scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper", subscription_tier: null }] };
  const captured = 22200;
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_f272", status: "succeeded", amount: captured, amount_received: captured,
    latest_charge: { id: "ch_f272", balance_transaction: { fee: STRIPE_FEE } },
  });
  stripeMock.refunds.create.mockResolvedValue({ id: "re_f272", amount: 1 });
  return captured;
}
const MARKED = { at: "2024-06-20T05:00:00Z" };
const refundLedger = () => scenario.writes.find((w) => w.table === "payment_refunds");
const noticeText = () => JSON.stringify(scenario.writes.filter((w) => w.table === "notifications").map((w) => w.payload));

describe("void-cancelled-payments: a paid quote job whose quoter could not be hired is refunded in full (owner 12-09)", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSharedMocks();
  });

  it("refunds every cent: the card fee and the $2 setup fee included, and says so", async () => {
    const captured = seed({ marker: MARKED });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_f272", amount: captured },
      { idempotencyKey: "cancel-refund-job-f272" },
    );
    expect(refundLedger()?.payload).toMatchObject({ is_partial: false, reason: expect.stringContaining("Quote booking could not be completed") });
    expect(noticeText()).toContain("you got all of it back, fees included");
  });

  it("[control] an ordinary cancel (no marker) keeps today's rule: the card fee and the setup fee are kept", async () => {
    const captured = seed({ marker: { at: null } });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_f272", amount: captured - 2000 - 200 },
      { idempotencyKey: "cancel-refund-job-f272" },
    );
    expect(noticeText()).not.toContain("fees included");
  });

  it("[control] a marked job with a confirmed Helpr keeps today's rule", async () => {
    const captured = seed({ marker: MARKED, confirmedHelper: true });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_f272", amount: captured - 2000 - 200 },
      { idempotencyKey: "cancel-refund-job-f272" },
    );
  });

  it("[control] a marker older than the job's cancel (an admin reopened it, then an ordinary cancel) keeps today's rule", async () => {
    const captured = seed({ marker: { at: "2024-06-18T05:00:00Z" } });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_f272", amount: captured - 2000 - 200 },
      { idempotencyKey: "cancel-refund-job-f272" },
    );
  });

  it("[control] a crew carrying the marker keeps today's rule (solo jobs only, as F272)", async () => {
    const captured = seed({ marker: MARKED, crew: true });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).not.toHaveBeenCalledWith(
      { payment_intent: "pi_f272", amount: captured },
      expect.anything(),
    );
  });

  it("a failed read of the marker moves no money this run", async () => {
    seed({ marker: { error: { message: "jobs down", code: "XX000" } } });
    const h = await load();
    const res = await h.fetch(cronReq());
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(JSON.stringify(await res.json())).toContain("quote_unhireable_read_failed");
  });

  it("before the column is deployed (42703) the job settles on today's rule", async () => {
    const captured = seed({ marker: { error: { message: "column jobs.quote_unhireable_cancelled_at does not exist", code: "42703" } } });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_f272", amount: captured - 2000 - 200 },
      { idempotencyKey: "cancel-refund-job-f272" },
    );
  });
});
