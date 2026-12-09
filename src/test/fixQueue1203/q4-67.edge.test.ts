/**
 * Fix queue 1203, packet Q4-67 (Jobs: posting a job, approving and releasing, tips), the edge-function half.
 * Runs the REAL create-payment and auto-release-payment through the edge harness.
 *
 * JOB-288: a poster's plain release (no posterFinishes) before the Helpr marked the job done is refused, on the first
 * read and on a re-read; auto-release-payment pays a poster's approval only on top of the Helpr's done.
 * JOB-298: a Helpr's release with no poster stamp writes no poster notice of its own (the status trigger sends the
 * named one), so the poster hears once.
 * JOB-291: resolve_revision's notice names the Helpr and only the controls the poster has ("Approve and release",
 * "Something's not right"), never "open a dispute", and carries job_id.
 * JOB-386: Stripe's one tip line says it is the total, by the Helpr's name; the tip itself is in the description.
 *
 * @mutate supabase/functions/create-payment/index.ts | if (isPoster && !forPoster && !isHelper && !posterFinishes && !jobRow.helper_completed_at) { | if (false) {
 * @mutate supabase/functions/auto-release-payment/index.ts | if ((j.poster_completed_at && j.helper_completed_at) \|\| instantIds.has(j.id)) approvedJobs.push(j); | if (j.poster_completed_at \|\| instantIds.has(j.id)) approvedJobs.push(j);
 * @mutate supabase/functions/create-payment/index.ts | title: `${fixHelprName} sent the fix`, | title: "Revision completed — review needed",
 * @mutate supabase/functions/create-payment/index.ts | product_data: { name: `Your tip for ${tipHelprFirst ?? "your Helpr"} (total)`, | product_data: { name: `Tip — ${job.title}`,
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { PAYABLE_CONNECT_ACCOUNT, resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { POSTER_RELEASE_BEFORE_HELPR_DONE } from "../../../supabase/functions/_shared/posterFinish";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";

const POSTER = { id: "poster-1", email: "poster@test.com" };
const HELPER = { id: "helper-1", email: "helper@test.com" };
const longAgo = new Date(Date.now() - 72 * 3600e3).toISOString();
const json = async (res: Response) => JSON.parse(await res.text()) as Record<string, unknown>;

const jobRow = (over: Record<string, unknown> = {}) => ({
  id: "job-1", title: "Mow two lawns", customer_id: POSTER.id, helper_id: HELPER.id, status: "in_progress", budget: 100,
  urgent_fee: 0, helper_fee_percent: 10, platform_fee_amount: 10, helper_confirmed_at: longAgo,
  poster_completed_at: null, helper_completed_at: null, stripe_payment_intent_id: "pi_123", payment_status: "escrow",
  is_group_job: false, has_active_dispute: false, ...over,
});

async function createPayment(body: Record<string, unknown>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
  stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_123", status: "succeeded" });
  const fn = await loadEdgeFunction("create-payment", { reuseModule: true });
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer t" }, body }));
  return { res, out: await json(res) };
}
const jobUpdates = () => scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
const notes = () => scenario.writes.filter((w) => w.table === "notifications")
  .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[]);

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
  resetSupabaseMock();
  resetSharedMocks();
});
afterEach(() => vi.unstubAllGlobals());

describe("Q4-67 JOB-288: the poster's plain release needs the Helpr's done", () => {
  it("JOB-288: refused before the Helpr marked it done: no stamp, no write, the poster is pointed to Mark done and release", async () => {
    scenario.authUser = POSTER;
    scenario.reads.jobs = { rows: [jobRow()] };
    const { out } = await createPayment({ action: "release", jobId: "job-1" });
    expect(out.error).toBe(POSTER_RELEASE_BEFORE_HELPR_DONE);
    expect(String(out.error)).toMatch(/Mark done and release/);
    expect(jobUpdates()).toHaveLength(0);
  });

  it("JOB-288: the same on an accepted job (the old path flipped it to in_progress with the poster's stamp)", async () => {
    scenario.authUser = POSTER;
    scenario.reads.jobs = { rows: [jobRow({ status: "accepted" })] };
    const { out } = await createPayment({ action: "release", jobId: "job-1" });
    expect(out.error).toBe(POSTER_RELEASE_BEFORE_HELPR_DONE);
    expect(jobUpdates()).toHaveLength(0);
  });

  it("JOB-288 control: with the Helpr's done, the poster's Approve completes the job", async () => {
    scenario.authUser = POSTER;
    scenario.reads.jobs = { rows: [jobRow({ helper_completed_at: longAgo })] };
    const { res, out } = await createPayment({ action: "release", jobId: "job-1" });
    expect(res.status).toBe(200);
    expect(out.bothDone).toBe(true);
    expect((jobUpdates()[0]?.payload as Record<string, unknown>).poster_completed_at).toBeTruthy();
  });
});

describe("Q4-67 JOB-288: auto-release pays an approval only on top of the Helpr's done", () => {
  const CRON_SECRET = "cron-q4-67";
  async function autoRelease() {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc",
      CRON_SECRET,
      RELEASE_PAYOUT_AUTO: "0",
    });
    const fn = await loadEdgeFunction("auto-release-payment");
    return fn.fetch(fn.request({ method: "POST", url: "https://edge.test/auto-release-payment", headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
  }
  function seedApproved(helperDone: string | null) {
    scenario.reads.jobs = {
      selectOverrides: [
        { includes: "revision_acceptance_deadline", result: { rows: [] } },
        { includes: "revision_deadline", result: { rows: [] } },
      ],
      rows: [jobRow({ poster_completed_at: new Date(Date.now() - 26 * 3600e3).toISOString(), helper_completed_at: helperDone, stripe_session_id: "cs_1", helpers_needed: 1, is_seed: false })],
    };
    scenario.reads.gift_cards = { rows: [] };
    scenario.reads.profiles = { rows: [], selectOverrides: [{ includes: "onboarding_fee_paid", result: { rows: [{ onboarding_fee_paid: true }] } }] };
    scenario.reads.platform_settings = { rows: [{ onboarding_fee_cents: 200 }] };
    scenario.reads.job_helpr_fault_rulings = { rows: [] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_123", status: "succeeded" });
  }
  const scheduled = () => jobUpdates().filter((w) => (w.payload as { payment_status?: string }).payment_status === "payout_pending");

  it("JOB-288: a poster stamp with no Helpr done is not paid", async () => {
    seedApproved(null);
    const res = await autoRelease();
    expect(res.status).toBe(200);
    expect(scheduled()).toHaveLength(0);
  });

  it("JOB-288 control: the poster's approval of a job the Helpr marked done is paid", async () => {
    seedApproved(new Date(Date.now() - 48 * 3600e3).toISOString());
    const res = await autoRelease();
    expect(res.status).toBe(200);
    expect(scheduled()).toHaveLength(1);
  });
});

describe("Q4-67 JOB-298: one 'marked done' for the poster", () => {
  it("JOB-298: a Helpr's release with no poster stamp writes no poster notice of its own", async () => {
    scenario.authUser = HELPER;
    scenario.reads.jobs = { rows: [jobRow({
      helper_arrived_at: longAgo, poster_confirmed_arrival_at: longAgo, helper_arrival_verified: true,
      proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
    })] };
    const { res, out } = await createPayment({ action: "release", jobId: "job-1" });
    expect(res.status).toBe(200);
    // The Helpr's stamp landed (the status trigger tells the poster, by name, from that write).
    expect((jobUpdates()[0]?.payload as Record<string, unknown>).helper_completed_at).toBeTruthy();
    expect(out.bothDone).toBeFalsy();
    expect(notes().filter((n) => n.user_id === POSTER.id)).toHaveLength(0);
  });
});

describe("Q4-67 JOB-291: the fix-sent notice names only controls the poster has", () => {
  it("JOB-291: by the Helpr's name, Approve and release or Something's not right, no 'open a dispute', with job_id", async () => {
    scenario.authUser = HELPER;
    scenario.reads.jobs = { rows: [jobRow({ status: "revision_requested", title: "Paint fence" })] };
    scenario.reads.profiles = { rows: [{ full_name: "Dana Smith" }] };
    const { res } = await createPayment({ action: "resolve_revision", jobId: "job-1" });
    expect(res.status).toBe(200);
    const toPoster = notes().filter((n) => n.user_id === POSTER.id);
    expect(toPoster).toHaveLength(1);
    expect(toPoster[0].title).toBe("Dana sent the fix");
    expect(toPoster[0].job_id).toBe("job-1");
    const msg = String(toPoster[0].message);
    expect(msg).toBe(`Dana sent the fix for "Paint fence". Check it, then tap Approve and release, or Something's not right if it still isn't right. If we don't hear from you in 72 hours, our team steps in. Your payment stays held until then.`);
    expect(msg).not.toMatch(/dispute/i);
    // Spanish for both (noticeEs shapes).
    expect(noticeInSpanish(String(toPoster[0].title))).toBe("Dana envió la corrección");
    expect(noticeInSpanish(msg)).toMatch(/^Dana envió la corrección de "Paint fence"\./);
  });
});

describe("Q4-67 JOB-386: Stripe's tip line says it is the total", () => {
  it("JOB-386: one line, 'Your tip for <Helpr> (total)', and the tip itself in the description", async () => {
    scenario.authUser = POSTER;
    scenario.reads.jobs = { rows: [{ id: "job-t", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", title: "Mow" }] };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }], selectOverrides: [{ includes: "full_name", result: { rows: [{ full_name: "Dana Smith" }] } }] };
    scenario.reads.ban_settlement_queue = { rows: [] };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_x", url: "https://checkout.stripe.test/x" });
    const { res } = await createPayment({ action: "tip", jobId: "job-t", amount: 15 });
    expect(res.status).toBe(200);
    const params = stripeMock.checkout.sessions.create.mock.calls[0][0] as { line_items: Array<{ price_data: { unit_amount: number; product_data: { name: string; description: string } } }> };
    expect(params.line_items).toHaveLength(1);
    const line = params.line_items[0].price_data;
    expect(line.product_data.name).toBe("Your tip for Dana (total)");
    expect(line.product_data.description).toBe(`Dana receives your whole $15.00 tip, for "Mow".`);
    expect(line.product_data.name).not.toMatch(/^Tip\b/);
    // The line is the whole charge (tip plus card cost), never the tip alone.
    expect(line.unit_amount).toBeGreaterThan(1500);
  });
});
