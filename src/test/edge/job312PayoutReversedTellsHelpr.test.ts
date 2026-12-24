/**
 * JOB-312: a job payout reversed outside a card dispute froze the job and told
 * only Slack. The Helpr now gets an in-app notice that says why their pay is on
 * hold. Runs the REAL handler source via the edge harness.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/_payoutReversedNotice.ts | title: `Your pay for "${t}" is on hold`, | title: `Payout reversed for "${t}"`,
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  });
  return loadEdgeFunction("stripe-webhook");
}

function arrange(jobRowsMatched: Array<{ id: string }>) {
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: `evt_job312_${jobRowsMatched.length}`,
    type: "transfer.reversed",
    data: { object: { id: "tr_job312", amount: 4500, amount_reversed: 4500, reversed: true, destination: "acct_helper" } },
  });
  scenario.writeSelectRows.payout_transfers = [{ job_id: "job-312", helper_id: "helper-312" }];
  scenario.writeSelectRows["jobs:update"] = jobRowsMatched;
  scenario.reads.jobs = { rows: [{ id: "job-312", title: "Rake the yard", payment_status: "released" }] };
}

const notices = () =>
  scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload])) as Array<Record<string, unknown>>;

describe("JOB-312: an unexplained payout reversal tells the Helpr", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  it("writes a financial_alerts notice to the Helpr once the job is frozen", async () => {
    const fn = await load();
    arrange([{ id: "job-312" }]);
    await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    const n = notices();
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({
      user_id: "helper-312",
      job_id: "job-312",
      type: "financial_alerts",
      link: "/profile?tab=earnings",
      title: 'Your pay for "Rake the yard" is on hold',
    });
    expect(String(n[0].message)).toContain('The $45.00 payout for "Rake the yard" was taken back');
    expect(noticeInSpanish(String(n[0].title))).toBe('Su pago por "Rake the yard" está retenido');
    expect(noticeInSpanish(String(n[0].message))).toMatch(/^El pago de \$45\.00 por "Rake the yard"/);
  });

  it("does not notify when the freeze matched no job (ops reconciles first)", async () => {
    const fn = await load();
    arrange([]);
    await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    expect(notices()).toHaveLength(0);
  });
});
