/**
 * Fix queue 1203, packets Q4-25 + Q4-135 (edge half): the emails and the referral cash-out.
 *
 * FTU-0566: the account-status footer (and every notice's sign-off) invites a reply, but every email left from
 * noreply@ with no Reply-To. send-notification-email (queued and direct), send-account-status-email, confirm-reminders
 * and auth-email-hook now set the support inbox as Reply-To.
 * FTU-0573: the new-job email (job_matches) carried a one-click List-Unsubscribe header but its visible footer link
 * needed a log-in. Its footer now also has "Stop new-job emails", the signed job_matches link; no other notice has it.
 * FTU-1362: the cash-out errors named screens that don't exist ("your Profile", "Payment settings"); they name
 * You › Money now (release-payout and instant-payout too).
 * FTU-0117: come-back step 2 promises "This is my last note, I promise." A member who got step 2 never gets the
 * win-back after it; a failed read of who got it sends no win-back that run.
 *
 * Runs the REAL function sources through the edge harness; Stripe, Resend and Supabase are doubled.
 *
 * @mutate supabase/functions/send-notification-email/index.ts |       reply_to: SUPPORT_EMAIL, |
 * @mutate supabase/functions/send-notification-email/index.ts |       ...(jobMatchStopUrl ? { jobMatchStopUrl } : {}), |
 * @mutate supabase/functions/send-notification-email/index.ts |     const jobMatchStopUrl = isJobMatch |     const jobMatchStopUrl = true
 * @mutate supabase/functions/cash-out-credits/index.ts | "Add your bank in You › Money first." | "You need to connect a Stripe account before cashing out. Go to your Profile to set this up."
 * @mutate supabase/functions/cash-out-credits/index.ts | Open You › Money to set it up again. | Open Payment settings to set it up again.
 * @mutate supabase/functions/engagement-automations/index.ts |       if (gotLastNote.has(user.user_id)) continue\n\n      const failure = await queueCommercial( |       const failure = await queueCommercial(
 * @mutate supabase/functions/engagement-automations/index.ts |     if (!lastNoteDefect) { |     if (lastNoteDefect !== undefined) {
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { buildUnsubscribeUrl, emailRenders, resetEmailMocks, sendWithResend, SUPPORT_EMAIL } from "../edge/mocks/email";
import { PAYABLE_CONNECT_ACCOUNT, resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { blankComments } from "../helpers/blankNonCode";

type Rendered = { type: { name: string }; props: Record<string, unknown> };
const enqueued = () =>
  (scenario.rpcCalls ?? []).filter((c) => c.name === "enqueue_email").map((c) => (c.args as { payload: Record<string, unknown> }).payload);
const fnSource = (name: string) =>
  blankComments(readFileSync(resolve(__dirname, `../../../supabase/functions/${name}/index.ts`), "utf8"));

async function sendNotice(type: string, prefCol: string) {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", RESEND_API_KEY: "re_test" });
  scenario.reads.notification_preferences = { rows: [{ user_id: "user-1", [prefCol]: true }] };
  scenario.reads.suppressed_emails = { rows: [] };
  scenario.reads.profiles = { rows: [{ email: "real.user@gmail.com", full_name: "Real User" }], selectOverrides: [{ includes: "is_seed", result: { rows: [] } }] };
  const fn = await loadEdgeFunction("send-notification-email");
  const res = await fn.fetch(fn.request({
    headers: { Authorization: "Bearer service-key" },
    body: { user_id: "user-1", title: type === "job_match" ? "New job posted" : "New application", message: "Mow two lawns in Lafayette", type },
  }));
  expect(res.status).toBe(200);
  return (emailRenders as Rendered[]).find((e) => e.type.name === "NotificationEmail");
}

describe("FTU-0566: a reply reaches a person", () => {
  beforeEach(() => {
    resetEnv(); resetSupabaseMock(); resetSharedMocks(); resetEmailMocks(); sendWithResend.mockClear();
  });

  it("FTU-0566: a notice email is queued with the support inbox as Reply-To", async () => {
    await sendNotice("application", "email_job_applications");
    const payloads = enqueued();
    expect(payloads).toHaveLength(1);
    expect(payloads[0].reply_to).toBe(SUPPORT_EMAIL);
  }, 15_000);

  it("FTU-0566: the direct-send fallback carries the same Reply-To", async () => {
    scenario.rpc.enqueue_email = { __rpcError: { message: "queue down" } };
    await sendNotice("application", "email_job_applications");
    expect(sendWithResend).toHaveBeenCalledTimes(1);
    expect((sendWithResend.mock.calls[0][1] as { replyTo?: string }).replyTo).toBe(SUPPORT_EMAIL);
  }, 15_000);

  it("FTU-0566: account-status, confirm-reminders and auth emails set the support inbox as Reply-To", () => {
    const status = fnSource("send-account-status-email");
    expect(status).toMatch(/sendWithResend\(resendApiKey, \{[^}]*replyTo: SUPPORT_EMAIL,/);
    const reminders = fnSource("confirm-reminders");
    expect(reminders).toMatch(/from: FROM_DEFAULT,\s*reply_to: SUPPORT_EMAIL,/);
    const auth = fnSource("auth-email-hook");
    expect(auth).toMatch(/sender_domain: SENDER_DOMAIN,\s*reply_to: SUPPORT_EMAIL,/);
    // The queue worker reads payload.reply_to (process-email-queue), so the field name is the one it sends.
    expect(fnSource("process-email-queue")).toMatch(/replyTo: payload\.reply_to/);
  });
});

describe("FTU-0573: the new-job email has a visible stop link", () => {
  beforeEach(() => {
    resetEnv(); resetSupabaseMock(); resetSharedMocks(); resetEmailMocks(); buildUnsubscribeUrl.mockClear();
  });

  it("FTU-0573: a job_match email gets the signed job_matches link in its footer", async () => {
    const email = await sendNotice("job_match", "email_job_matches");
    expect(buildUnsubscribeUrl).toHaveBeenCalledWith("real.user@gmail.com", "job_matches");
    expect(email?.props.jobMatchStopUrl).toBe("https://app.test/unsubscribe?e=real.user%40gmail.com");
    // Still transactional: no marketing footer.
    expect(email?.props.unsubscribeUrl).toBeUndefined();
  }, 15_000);

  it("FTU-0573: any other notice has no stop link (an account notice must never carry one)", async () => {
    const email = await sendNotice("application", "email_job_applications");
    expect(email).toBeDefined();
    expect(email?.props.jobMatchStopUrl).toBeUndefined();
    expect(buildUnsubscribeUrl).not.toHaveBeenCalled();
  }, 15_000);

  it("FTU-0573: the footer draws the link in both languages", () => {
    const tpl = blankComments(readFileSync(resolve(__dirname, "../../../supabase/functions/_shared/email-templates/notification.tsx"), "utf8"));
    expect(tpl).toContain("stopJobs: 'Stop new-job emails'");
    expect(tpl).toContain("stopJobs: 'Dejar de recibir correos de trabajos nuevos'");
    expect(tpl).toMatch(/\{jobMatchStopUrl \? \([\s\S]*href=\{jobMatchStopUrl\}[\s\S]*\{w\.stopJobs\}/);
  });
});

describe("FTU-1362: the cash-out errors name the real screen", () => {
  const USER = { id: "helper-1", email: "helper@example.com" };
  const post = async () => {
    const fn = await loadEdgeFunction("cash-out-credits");
    return fn.fetch(fn.request({ method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer caller.jwt.sig" }, body: { attemptId: "11111111-2222-4333-8444-555555555555" } }));
  };
  beforeEach(() => {
    resetEnv(); resetSupabaseMock(); resetSharedMocks(); resetStripeMock();
    stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    setEnv({ SUPABASE_URL: "https://project.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", SECRET_KEY: "service-key", STRIPE_SECRET_KEY: "sk_test_cashout" });
    scenario.authUser = USER;
  });

  it("FTU-1362: no payout account says to set it up in You › Money", async () => {
    scenario.reads.profiles = { rows: [{ stripe_account_id: null }] };
    const res = await post();
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(error).toBe("Add your bank in You › Money first.");
    expect(error).not.toMatch(/Profile|Payment settings/);
  }, 15_000);

  it("FTU-1362: an unusable payout account says to open You › Money", async () => {
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
    stripeMock.accounts.retrieve.mockResolvedValue({
      ...PAYABLE_CONNECT_ACCOUNT, payouts_enabled: false, charges_enabled: false, capabilities: { transfers: "inactive" },
      requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" },
    });
    const res = await post();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Your payout account needs attention. Open You › Money to set it up again. Your credits are safe.");
  }, 15_000);

  it("FTU-1362: release-payout and instant-payout no longer name Payment settings", () => {
    expect(fnSource("release-payout")).toContain("must be set up again in You › Money. Nothing was moved.");
    for (const f of ["cash-out-credits", "release-payout", "instant-payout"]) expect(fnSource(f)).not.toMatch(/Payment settings|Go to your Profile/);
  });
});

describe("FTU-0117: no win-back after the founder's last note", () => {
  const CRON_SECRET = "cron-secret";
  const load = async () => {
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
    return loadEdgeFunction("engagement-automations");
  };
  const run = async () => {
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
    return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
  };
  beforeEach(() => {
    resetEnv(); resetSupabaseMock(); resetSharedMocks(); resetEmailMocks();
    scenario.rpc.owner_waiting_counts = Object.fromEntries(["disputes", "payouts", "stalled", "declutter_problems", "declutter_flagged", "declutter_held", "declutter_ship_claims", "shops", "reports", "support", "fraud", "banreview", "idvreview", "credentials", "exceptions", "jobs"].map((k) => [k, 0]));
    scenario.rpc.owner_daily_summary_stats = {
      new_users: 0, jobs_posted: 0, items_posted: 0, jobs_completed: 0, items_sold: 0, sales_cents: 0,
      open_reports: 0, failed_payouts: 0, member_errors: 0, members_with_errors: 0, top_sources: [], job_fee_revenue: 0,
    };
    scenario.reads.suppressed_emails = { rows: [] };
    scenario.reads.notification_preferences = { rows: [] };
    scenario.reads.user_roles = { rows: [] };
    scenario.reads.jobs = { rows: [] };
    scenario.reads.messages = { rows: [] };
    scenario.reads.reports = { rows: [] };
    // Nobody due a drip step; one member due the win-back.
    scenario.reads.profiles = {
      rows: [],
      selectOverrides: [
        { includes: "drip_step", result: { rows: [] } },
        { includes: "approval_email_count", result: { rows: [] } },
      ],
    };
    scenario.rpc.win_back_recipients = [{ user_id: "user-2", full_name: "Lee", email: "lee@example.com", language: "en" }];
    // No come-back claim in the last 20 hours (the base read); step 2 answered per test (eqOverrides on email_step). As of 2026-12-03.
    scenario.reads.come_back_email_sends = { rows: [] };
  });

  it("FTU-0117: a member who got come-back step 2 is never sent the win-back", async () => {
    scenario.reads.come_back_email_sends = { rows: [], eqOverrides: [{ column: "email_step", value: 2, result: { rows: [{ user_id: "user-2" }] } }] };
    const r = await run();
    expect(r.status).toBe(200);
    expect(r.body.reEngagement).toBe(0);
    const read = (scenario.readQueries ?? []).find((q) => q.table === "come_back_email_sends" && q.filters.some((f) => f.op === "eq" && f.column === "email_step" && f.value === 2));
    expect(read, "reads who got step 2, with no time limit").toBeDefined();
    expect(read!.filters.some((f) => f.column === "claimed_at")).toBe(false);
  }, 15_000);

  it("FTU-0117: control, a member who never got step 2 is sent the win-back", async () => {
    const r = await run();
    expect(r.body.reEngagement).toBe(1);
  }, 15_000);

  it("FTU-0117: a failed read of who got step 2 sends no win-back (fails closed)", async () => {
    scenario.reads.come_back_email_sends = { rows: [], eqOverrides: [{ column: "email_step", value: 2, result: { error: { message: "permission denied" } } }] };
    const r = await run();
    expect(r.body.reEngagement).toBe(0);
    expect(String((r.body.errors as string[] | undefined)?.join(" ") ?? "")).toMatch(/come-back last-note query/);
  }, 15_000);
});
