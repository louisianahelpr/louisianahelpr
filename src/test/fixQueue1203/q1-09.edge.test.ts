/**
 * Fix queue 12-03, packet Q1-09, JOB-499 (Q1972): a crew job's bank payment fails after a member's part is done.
 * cancel_job_after_failed_bank_payment answers not_cancellable, and the handler's un-fund path decided who to tell
 * with `hired = job.helper_id && job.helper_confirmed_at`, which is always false on a crew (it has no jobs.helper_id).
 * So no crew member was told their pay is on hold, and the poster read "Helprs can't see it or be hired for it" about
 * a crew that was working or done. Now each confirmed member is told (a member whose part is done: the payout is on
 * hold) and the poster reads "We've let your crew know."
 *
 * Runs the REAL stripe-webhook source through the edge harness; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |   if (job.is_group_job === true) { |   if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |     helperNotice(m.helper_id, workDone \|\| m.helper_completed_at !== null); |     helperNotice(m.helper_id, workDone);
 * @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |       message: crew.length > 0 |       message: false
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const PI = "pi_ach_crew";

async function loadConfigured(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  });
  return loadEdgeFunction("stripe-webhook");
}

const notices = () =>
  scenario.writes
    .filter((w) => w.table === "notifications")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload])) as Array<Record<string, unknown>>;

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
});

describe("Q1-09 JOB-499", () => {
  it("JOB-499: a crew's bank payment fails with one member's part done: every confirmed member is told, the poster hears 'We've let your crew know'", async () => {
    const fn = await loadConfigured();
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: `evt_${PI}`,
      type: "payment_intent.payment_failed",
      data: { object: { id: PI, metadata: { job_id: "job-crew" } } },
    });
    scenario.reads.jobs = {
      rows: [{
        id: "job-crew", customer_id: "poster-1", title: "Move a couch upstairs", status: "in_progress", payment_status: "escrow",
        stripe_session_id: "cs_live_done", stripe_payment_intent_id: PI, helper_id: null, helper_confirmed_at: null,
        is_group_job: true, is_seed: false,
      }],
    };
    // The confirmed members (the read asks for helper_id and helper_confirmed_at not null): one finished, one working.
    scenario.reads.group_job_helpers = {
      rows: [
        { helper_id: "member-done", helper_completed_at: "2026-12-02T20:00:00Z" },
        { helper_id: "member-working", helper_completed_at: null },
      ],
    };
    scenario.reads.payout_transfers = { rows: [] };
    scenario.reads.dispute_settlement_claims = { rows: [] };
    scenario.rpc.cancel_job_after_failed_bank_payment = { outcome: "not_cancellable", status: "in_progress" };
    scenario.writeSelectRows.jobs = [{ id: "job-crew" }];
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });

    const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    expect(res.status).toBe(200);

    const sent = notices();
    expect(sent.length).toBeGreaterThan(0);
    const to = (id: string) => sent.filter((n) => n.user_id === id);
    expect(to("member-done")).toHaveLength(1);
    expect(String(to("member-done")[0].message)).toMatch(/payout for it is on hold/);
    expect(to("member-working")).toHaveLength(1);
    expect(String(to("member-working")[0].message)).toMatch(/Please stop work on it for now/);
    const poster = to("poster-1");
    expect(poster).toHaveLength(1);
    expect(String(poster[0].message)).toMatch(/We've let your crew know\./);
    expect(String(poster[0].message)).not.toMatch(/Helprs can't see it/);
    // The read was scoped to this job's confirmed members.
    const crewRead = scenario.readQueries.find((q) => q.table === "group_job_helpers");
    expect(crewRead?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "job_id", value: "job-crew" }),
      expect.objectContaining({ op: "not", column: "helper_id", operator: "is", value: null }),
      expect.objectContaining({ op: "not", column: "helper_confirmed_at", operator: "is", value: null }),
    ]));
  });
});
