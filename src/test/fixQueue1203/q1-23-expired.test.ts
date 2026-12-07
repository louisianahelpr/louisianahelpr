/**
 * Fix queue 1203, packet Q1-23, JOB-412: applicants were never told when a listing closed without a hire.
 *
 * auto-expire-jobs' past-start branch cancels the listing; the jobs trigger closes every pending application with
 * closed_reason 'job_cancelled', and notify_on_application stays quiet for an applicant nobody hired or offered (owner
 * 2026-10-21, written for a POSTER's cancel). Prod 11-29: 27 applicants on two expired listings heard nothing. Each
 * of those applicants now gets one notice. Runs the REAL function source through the edge harness.
 *
 * @mutate supabase/functions/auto-expire-jobs/index.ts |         if (applicantIds.length > 0) { |         if (false) {
 * @mutate supabase/functions/auto-expire-jobs/index.ts |         .eq("closed_reason", "job_cancelled"); |         .eq("closed_reason", "job_cancelled").limit(0);
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const CRON_SECRET = "cron-secret-q123-expired";

async function load(): Promise<EdgeHarness> {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
  return loadEdgeFunction("auto-expire-jobs");
}

const lastWeek = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" })
  .format(new Date(Date.now() - 7 * 24 * 3_600_000));

function seed(job: Record<string, unknown>, apps: Array<{ helper_id: string | null }>) {
  scenario.reads.jobs = {
    rows: [],
    selectOverrides: [
      { includes: "accepted_at", result: { rows: [] } },
      { includes: "*", result: { rows: [job] } },
    ],
  };
  scenario.reads.applications = { rows: apps };
  scenario.writeSelectRows.jobs = [{ id: job.id }];
  scenario.rpc.start_underfilled_crews = 0;
  scenario.rpc.expire_unanswered_offers = 0;
  scenario.rpc.expire_pending_direct_offers = 0;
}

const job = (over: Record<string, unknown> = {}) => ({
  id: "job-exp", title: "Deep clean 2 bedroom house", customer_id: "poster-1", helper_id: null, status: "open",
  payment_status: "escrow", date_needed: lastWeek, expires_at: null, is_group_job: false,
  offered_to_helper_id: null, direct_offer_status: null, ...over,
});

async function run(fn: EdgeHarness, status = 200): Promise<string> {
  const res = await fn.fetch(fn.request({
    method: "POST", headers: { Authorization: `Bearer ${CRON_SECRET}` }, url: "https://edge.test/auto-expire-jobs",
  }));
  const body = await res.text();
  expect(res.status, body).toBe(status);
  return body;
}

const notices = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert")
  .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[]);

describe("Q1-23 JOB-412: an expired listing tells its applicants", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
  });

  it("JOB-412: every applicant the expiry closed gets one 'This job closed' notice, beside the poster's", async () => {
    const fn = await load();
    seed(job(), [{ helper_id: "helpr-a" }, { helper_id: "helpr-b" }, { helper_id: "helpr-a" }, { helper_id: null }]);
    await run(fn);
    const toApplicants = notices().filter((n) => n.title === "This job closed");
    expect(toApplicants.map((n) => n.user_id).sort()).toEqual(["helpr-a", "helpr-b"]);
    for (const n of toApplicants) {
      expect(n).toMatchObject({
        job_id: "job-exp",
        type: "job_updates",
        link: "/jobs?tab=browse",
        message: '"Deep clean 2 bedroom house" closed without anyone being hired. Nothing for you to do. Keep applying.',
      });
      // A Spanish reader gets it in Spanish in the bell, the toast and push (NOTICE_SHAPES).
      expect(noticeInSpanish(n.title as string)).toBe("Este trabajo se cerró");
      expect(noticeInSpanish(n.message as string)).toBe(
        '"Deep clean 2 bedroom house" se cerró sin que contrataran a nadie. No tiene que hacer nada. Siga postulándose.',
      );
    }
    // The poster still gets their own expiry notice.
    expect(notices().filter((n) => n.user_id === "poster-1").map((n) => n.title)).toEqual(["Job auto-cancelled"]);
    // It reads only the applications this cancel closed, uncapped.
    const q = scenario.readQueries.find((r) => r.table === "applications");
    expect(q?.limit ?? null).toBeNull();
    expect(q?.filters.filter((f) => f.op === "eq").map((f) => [f.column, f.value])).toEqual([
      ["job_id", "job-exp"], ["status", "rejected"], ["closed_reason", "job_cancelled"],
    ]);
  });

  it("JOB-412: a Helpr with a pending direct offer (already told by the trigger) is not told twice", async () => {
    const fn = await load();
    seed(job({ offered_to_helper_id: "helpr-offered", direct_offer_status: "pending" }),
      [{ helper_id: "helpr-offered" }, { helper_id: "helpr-c" }]);
    await run(fn);
    expect(notices().filter((n) => n.title === "This job closed").map((n) => n.user_id)).toEqual(["helpr-c"]);
  });

  it("JOB-412: a listing nobody applied to sends no applicant notice; an unread applicant list is a defect", async () => {
    const fn = await load();
    seed(job(), []);
    await run(fn);
    expect(notices().some((n) => n.title === "This job closed")).toBe(false);

    resetSupabaseMock();
    resetSharedMocks();
    const fn2 = await load();
    seed(job(), [{ helper_id: "helpr-a" }]);
    scenario.reads.applications = { rows: [], error: { message: "permission denied" } };
    // A defect makes the cron answer 500 (cronResult), which is how it pages.
    const body = await run(fn2, 500);
    expect(body).toContain("expired-listing applicants for job job-exp not read: permission denied");
  });

  it("JOB-412: a never-funded listing (never shown to anyone) is closed quietly, no applicant notice", async () => {
    const fn = await load();
    seed(job({ payment_status: "pending" }), [{ helper_id: "helpr-a" }]);
    await run(fn);
    expect(notices()).toEqual([]);
  });
});
