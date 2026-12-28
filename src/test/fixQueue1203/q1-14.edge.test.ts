/**
 * Fix queue 1203, packet Q1-14 (Jobs: paying to post), edge half. Runs the REAL create-payment source through the
 * edge harness; Stripe and Supabase are doubled (nothing reaches Stripe).
 *
 * JOB-564: an admin who is the job's poster, its Helpr or on its crew is refused by admin_release_dispute,
 *          admin_refund_dispute, admin_refund_general and admin_bill_helpr_fault, with no Stripe call made.
 * JOB-366: a tip for the same Helpr paid in the last 10 minutes opens no second page (unless confirmAnother), and
 *          the tip page returns to /posts naming the job and the Helpr.
 * JOB-049: the job checkout's cancel return names the job; expire_checkout closes the job's open page and clears it,
 *          is poster-only, and answers a completed page as paid.
 *
 * @mutate supabase/functions/create-payment/index.ts |   if (job.customer_id === userId \|\| job.helper_id === userId) return refuse(ADMIN_PARTY_MESSAGE, 403); |
 * @mutate supabase/functions/create-payment/index.ts |   return rows.some((r) => r.helper_id === userId) ? refuse(ADMIN_PARTY_MESSAGE, 403) : null; |   return null;
 * @mutate supabase/functions/create-payment/index.ts |     return refuse(ADMIN_PARTY_ROSTER_UNREAD, 503); |     return null;
 * @mutate supabase/functions/create-payment/index.ts |       // JOB-564: an admin who is on this job never releases its money to anyone, themself included.\n      { const party = await refuseAdminParty(supabaseAdmin, job, user.id); if (party) return party; } |
 * @mutate supabase/functions/create-payment/index.ts |       { const party = await refuseAdminParty(supabaseAdmin, partyJob, user.id); if (party) return party; } |
 * @mutate supabase/functions/create-payment/index.ts |       if (body.confirmAnother !== true) { |       if (false) {
 * @mutate supabase/functions/create-payment/index.ts |       if (session.status === "complete" \|\| session.payment_status === "paid") return xReply({ paid: true }); |
 * @mutate supabase/functions/create-payment/index.ts |       if (!xJob \|\| xJob.customer_id !== user.id) return xReply({ error: "Job not found" }, 404); |
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { PAYABLE_CONNECT_ACCOUNT, resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const ADMIN_PARTY_MESSAGE = "You're part of this job, so another admin has to do this. Nothing was changed.";

const AUTH = { Authorization: "Bearer test-jwt" };
const POSTER = { id: "poster-1", email: "poster@test.com" };
const HELPER = { id: "helper-1", email: "helper@test.com" };
const ADMIN = { id: "admin-1", email: "admin@test.com" };

async function call(user: { id: string; email: string }, body: Record<string, unknown>) {
  scenario.authUser = user;
  stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
  const fn = await loadEdgeFunction("create-payment", { reuseModule: true });
  const res = await fn.fetch(fn.request({ headers: AUTH, body }));
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}

/** Every Stripe money or session call create-payment could make on these paths. */
function stripeCalls(): number {
  return [
    stripeMock.transfers.create, stripeMock.refunds.create, stripeMock.refunds.list,
    stripeMock.paymentIntents.retrieve, stripeMock.paymentIntents.cancel, stripeMock.checkout.sessions.retrieve,
    stripeMock.checkout.sessions.expire, stripeMock.checkout.sessions.create,
  ].reduce((n, f) => n + f.mock.calls.length, 0);
}

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
  resetSupabaseMock();
  resetSharedMocks();
});

describe("JOB-564: an admin on the job never moves its money", () => {
  const ACTIONS = ["admin_release_dispute", "admin_refund_dispute", "admin_refund_general", "admin_refund_quote", "admin_bill_helpr_fault"] as const;
  const disputed = (over: Record<string, unknown>) => {
    scenario.rpc.has_role = true;
    scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", payment_status: "escrow",
      budget: 100, urgent_fee: 0, platform_fee_amount: 10, title: "Disputed job", stripe_payment_intent_id: "pi_d", ...over }] };
    scenario.reads.job_helpr_fault_rulings = { rows: [{ helper_id: HELPER.id, card_fee_cents: null }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_d", status: "succeeded", latest_charge: "ch_d", amount: 11000, amount_received: 11000 });
    stripeMock.transfers.create.mockResolvedValue({ id: "tr_d" });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_d", status: "succeeded" });
    stripeMock.refunds.list.mockResolvedValue({ data: [] });
  };

  for (const action of ACTIONS) {
    it(`JOB-564: ${action} refuses the admin who is the job's Helpr, then its poster, with no Stripe call`, async () => {
      disputed({ helper_id: ADMIN.id });
      const asHelpr = await call(ADMIN, { action, jobId: "job-1", everything: true });
      expect(asHelpr.status).toBe(403);
      expect(asHelpr.body.error).toBe(ADMIN_PARTY_MESSAGE);
      disputed({ customer_id: ADMIN.id });
      const asPoster = await call(ADMIN, { action, jobId: "job-1", everything: true });
      expect(asPoster.body.error).toBe(ADMIN_PARTY_MESSAGE);
      expect(stripeCalls()).toBe(0);
      expect(scenario.writes.filter((w) => w.table === "jobs")).toEqual([]);
    });
  }

  it("JOB-564: a crew member who is an admin is refused too; an unreadable roster refuses", async () => {
    disputed({ helper_id: null, is_group_job: true, helpers_needed: 3 });
    scenario.reads.group_job_helpers = { rows: [{ helper_id: ADMIN.id }] };
    expect((await call(ADMIN, { action: "admin_refund_general", jobId: "job-1", everything: true })).body.error).toBe(ADMIN_PARTY_MESSAGE);
    // Only the party check's own read fails (the Stripe-mode read, "job_id, helper_id", still answers).
    scenario.reads.group_job_helpers = { error: { message: "connection reset" }, selectOverrides: [{ includes: "job_id", result: { rows: [] } }] };
    expect((await call(ADMIN, { action: "admin_refund_dispute", jobId: "job-1" })).body.error).toMatch(/Helpr roster/);
    expect(stripeCalls()).toBe(0);
  });

  it("JOB-564: control: an admin who is not on the job still releases a dispute", async () => {
    disputed({});
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
    scenario.reads.user_roles = { rows: [] };
    const res = await call(ADMIN, { action: "admin_release_dispute", jobId: "job-1" });
    expect(res.status).toBe(200);
    expect(stripeMock.transfers.create).toHaveBeenCalled();
  });
});

describe("JOB-366: no second tip page right after a paid tip", () => {
  const tipScene = (recent: Array<Record<string, unknown>>) => {
    scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", title: "Mow lawn" }] };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
    scenario.reads.tips = { rows: [], selectOverrides: [{ includes: "created_at", result: { rows: recent } }] };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_tip", url: "https://checkout.stripe.test/tip" });
  };

  it("JOB-366: a paid tip in the last 10 minutes is answered as paid, with no page; confirmAnother opens one", async () => {
    tipScene([{ id: "tip-1", created_at: new Date().toISOString() }]);
    const again = await call(POSTER, { action: "tip", jobId: "job-1", amount: 15 });
    expect(again.body).toEqual({ paid: true, recent: true });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    const q = scenario.readQueries.find((r) => r.table === "tips" && r.cols.includes("created_at"));
    expect(q?.filters).toEqual(expect.arrayContaining([
      { op: "eq", column: "payment_status", value: "paid" },
      { op: "eq", column: "tipper_id", value: POSTER.id },
      { op: "eq", column: "helper_id", value: HELPER.id },
    ]));
    const since = Date.parse(String(q?.filters.find((f) => f.op === "gte" && f.column === "created_at")?.value));
    expect(Date.now() - since).toBeGreaterThan(9 * 60 * 1000);
    expect(Date.now() - since).toBeLessThan(11 * 60 * 1000);

    const deliberate = await call(POSTER, { action: "tip", jobId: "job-1", amount: 15, confirmAnother: true });
    expect(deliberate.status).toBe(200);
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  it("JOB-366: the tip page returns to /posts naming the job and the Helpr", async () => {
    tipScene([]);
    const res = await call(POSTER, { action: "tip", jobId: "job-1", amount: 15 });
    expect(res.status).toBe(200);
    const args = stripeMock.checkout.sessions.create.mock.calls[0][0] as { success_url: string; cancel_url: string };
    expect(new URL(args.success_url).pathname).toBe("/posts");
    expect(new URL(args.success_url).searchParams.get("tipped")).toBe("job-1");
    expect(new URL(args.success_url).searchParams.get("tip_to")).toBe(HELPER.id);
  });
});

describe("JOB-049: backing out of the job checkout", () => {
  it("JOB-049: the cancel return names the job, so Post a job can reopen Review", async () => {
    scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, title: "Mow", budget: 100, urgent_fee: 0, category: "yard_work",
      payment_status: "unpaid", status: "open", zip_code: "70503" }] };
    scenario.reads.platform_settings = { rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 200 }] };
    scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true, subscription_tier: "pro" }] };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_new", url: "https://checkout.stripe.test/cs_new" });
    stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc", tax_amount_exclusive: 0 });
    const res = await call(POSTER, { action: "escrow", jobId: "job-1" });
    expect(res.status).toBe(200);
    const args = stripeMock.checkout.sessions.create.mock.calls[0][0] as { cancel_url: string };
    const cancel = new URL(args.cancel_url);
    expect(cancel.pathname).toBe("/post-job");
    expect(cancel.searchParams.get("checkout")).toBe("cancelled");
    expect(cancel.searchParams.get("left_job")).toBe("job-1");
  });

  it("JOB-049: expire_checkout closes the poster's open page and clears it from the job", async () => {
    scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, payment_status: "unpaid", stripe_session_id: "cs_old" }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_old", status: "open", payment_status: "unpaid" });
    stripeMock.checkout.sessions.expire.mockResolvedValue({ id: "cs_old", status: "expired" });
    const res = await call(POSTER, { action: "expire_checkout", jobId: "job-1" });
    expect(res.body).toEqual({ expired: true });
    expect(stripeMock.checkout.sessions.expire).toHaveBeenCalledWith("cs_old");
    const clear = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
    expect(clear?.payload).toEqual({ stripe_session_id: null });
    expect(clear?.filters).toEqual(expect.arrayContaining([
      { op: "eq", column: "id", value: "job-1" },
      { op: "eq", column: "stripe_session_id", value: "cs_old" },
    ]));
  });

  it("JOB-049: a page that was paid is answered as paid and never expired; someone else's job is not found", async () => {
    scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, payment_status: "unpaid", stripe_session_id: "cs_old" }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_old", status: "complete", payment_status: "paid" });
    expect((await call(POSTER, { action: "expire_checkout", jobId: "job-1" })).body).toEqual({ paid: true });
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    const stranger = await call(HELPER, { action: "expire_checkout", jobId: "job-1" });
    expect(stranger.status).toBe(404);
    expect(scenario.writes.filter((w) => w.table === "jobs")).toEqual([]);
  });
});
