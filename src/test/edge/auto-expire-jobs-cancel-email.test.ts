/**
 * Q1817: "Job auto-cancelled" reached the poster in the app and by push only.
 *
 * Measured on prod for job 5d43debf (auto-expire-jobs, 2026-10-11 15:00:01Z):
 * notification_logs held one push row and no email row, and email_send_log had
 * no row for that poster. auto-expire-jobs wrote the notification with
 * insertNotifications and never called send-notification-email, and no
 * notifications trigger sends email, so a poster who was not in the app never
 * heard that their PAID job had been cancelled.
 *
 * Runs the REAL function source through the edge harness; the email call is
 * recorded in mocks/shared.ts `notificationEmails`, never sent.
 *
 * The second describe is the CLASS guard: every notification an edge function
 * writes whose title says "cancel" is classified, both ways, and each one that
 * goes to the poster about their own job must be emailed by its file.
 */
// @mutate supabase/functions/auto-expire-jobs/index.ts |       if (job.customer_id) { |       if (false) {
// @mutate supabase/functions/auto-expire-jobs/index.ts |         defects.record(`past-date cancel for job ${job.id} (payment_status ${job.payment_status ?? "none"}): ${cancelError.message}`); |         void cancelError;
// @mutate supabase/functions/auto-expire-jobs/index.ts |             if (sent?.success === false) { |             if (false) {
// @mutate supabase/functions/auto-expire-jobs/index.ts |       if (!noticeLanded) { |       if (false) {
// @mutate supabase/functions/auto-expire-jobs/index.ts |       if (job.payment_status === "held") cancelQuery = cancelQuery.eq("payment_status", "held"); |
// @mutate supabase/functions/auto-expire-jobs/index.ts |           .in("state", ["authorized", "scheduled", "needs_action", "failed"]); |           ;
// @mutate supabase/functions/auto-expire-jobs/index.ts | if (canStillPickNewDate(job, Date.now())) continue; |
// @mutate supabase/functions/auto-expire-jobs/index.ts | : job.payment_status === "escrow" ? " If money is owed back to you, we'll send you a separate notice with the amount." : "" | : ""
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { join } from "node:path";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, notificationEmails, notificationEmailAnswer } from "./mocks/shared";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { blankComments } from "../helpers/blankNonCode";

const CRON_SECRET = "cron-secret-expire-email";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    CRON_SECRET,
  });
  return loadEdgeFunction("auto-expire-jobs");
}

function cronRequest(fn: EdgeHarness): Request {
  return fn.request({
    method: "POST",
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
    url: "https://edge.test/auto-expire-jobs",
  });
}

/** One open job, dated last week, in step 2's `select("*")` read only. */
function seedPastOpenJob(row: Record<string, unknown>) {
  scenario.reads.jobs = {
    rows: [],
    selectOverrides: [
      // Step 1 is the only read that names accepted_at: nothing to re-open.
      { includes: "accepted_at", result: { rows: [] } },
      { includes: "*", result: { rows: [row] } },
    ],
  };
  scenario.writeSelectRows.jobs = [{ id: row.id }];
  scenario.rpc.start_underfilled_crews = 0;
  scenario.rpc.expire_unanswered_offers = 0;
  scenario.rpc.expire_pending_direct_offers = 0;
}

const lastWeek = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" })
  .format(new Date(Date.now() - 7 * 24 * 3_600_000));

describe("auto-expire-jobs · Q1817: the auto-cancel notice is emailed to the poster", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
  });

  it("a FUNDED open job past its date is cancelled and its poster gets the notice by email", async () => {
    const fn = await load();
    seedPastOpenJob({
      id: "job-past", title: "Mow the lawn", customer_id: "poster-1", status: "open",
      payment_status: "escrow", date_needed: lastWeek, expires_at: null, is_group_job: false,
    });
    const res = await fn.fetch(cronRequest(fn));
    expect(res.status).toBe(200);
    const inApp = scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert")
      .map((w) => w.payload as Record<string, unknown>);
    expect(inApp.map((n) => n.title)).toEqual(["Your job expired"]);
    expect(notificationEmails).toHaveLength(1);
    expect(notificationEmails[0]).toMatchObject({
      user_id: "poster-1", job_id: "job-past", title: "Your job expired", type: "job_updates", link: "/post-job?rebook=job-past",
    });
  });

  // lh-silent-failure review of a94132b78: the failure branches, each shown able to fail.
  const funded = (over: Record<string, unknown> = {}) => ({
    id: "job-past", title: "Mow the lawn", customer_id: "poster-1", status: "open",
    payment_status: "escrow", date_needed: lastWeek, expires_at: null, is_group_job: false, ...over,
  });

  // FTU-0242: "expired" alone left a poster who had paid wondering about the money.
  it("tells a poster who paid that the refund notice is coming, and a held-card poster that nothing was charged", async () => {
    const message = async (payment_status: string) => {
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await load();
      seedPastOpenJob(funded({ payment_status }));
      await fn.fetch(cronRequest(fn));
      const row = scenario.writes.find((w) => w.table === "notifications" && w.op === "insert")?.payload as Record<string, unknown>;
      return String(row.message);
    };
    const paid = await message("escrow");
    expect(paid).toContain("If money is owed back to you, we'll send you a separate notice with the amount.");
    expect(noticeInSpanish(paid)).toMatch(/Si le corresponde dinero de vuelta, le enviaremos otro aviso con el monto\.$/);
    const held = await message("held");
    expect(held).toContain("Your card was not charged.");
    expect(held).not.toContain("owed back to you");
  });

  // JOB-417 (owner 2026-12-22): after a no-show the poster has 24 hours to pick a new date.
  it("leaves a no-show job alone for 24 hours, then cancels it; a series visit gets no 24 hours", async () => {
    const cancelled = async (over: Record<string, unknown>) => {
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await load();
      seedPastOpenJob(funded(over));
      expect((await fn.fetch(cronRequest(fn))).status).toBe(200);
      return scenario.writes.some((w) => w.table === "notifications" && w.op === "insert");
    };
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    expect(await cancelled({ no_show_reported_at: hoursAgo(23) })).toBe(false);
    expect(await cancelled({ no_show_reported_at: hoursAgo(25) })).toBe(true);
    expect(await cancelled({ no_show_reported_at: hoursAgo(1), parent_job_id: "series-1" })).toBe(true);
  });

  it("an email the sender answers 200 success:false (queue and direct send both failed) is a defect", async () => {
    const fn = await load();
    seedPastOpenJob(funded());
    notificationEmailAnswer.body = { success: false, reason: "send_failed" };
    const body = await (await fn.fetch(cronRequest(fn))).text();
    expect(notificationEmails).toHaveLength(1);
    expect(body).toContain("auto-cancel email for job job-past: not sent (send_failed)");
  });

  // Q1890 (lh-money-escrow@1cf5c9e8f#3): the past-date cancel write failing only logged, so a funded past-dated job
  // left open was invisible in the cron's result.
  it("a past-date cancel write that errors is a defect in the cron result, and the poster is not told", async () => {
    const fn = await load();
    seedPastOpenJob(funded());
    scenario.writeErrors.jobs = { message: "canceling statement due to statement timeout", code: "57014" };
    const body = await (await fn.fetch(cronRequest(fn))).text();
    expect(body).toContain("past-date cancel for job job-past (payment_status escrow): canceling statement due to statement timeout");
    expect(scenario.writes.some((w) => w.table === "notifications" && w.op === "insert")).toBe(false);
  });

  it("an email the sender skipped (opted out or seed boundary) is not a defect", async () => {
    const fn = await load();
    seedPastOpenJob(funded());
    notificationEmailAnswer.body = { success: true, skipped: true };
    const body = await (await fn.fetch(cronRequest(fn))).text();
    expect(body).not.toContain("auto-cancel email");
  });

  it("an email answered HTTP 500 is a defect", async () => {
    const fn = await load();
    seedPastOpenJob(funded());
    notificationEmailAnswer.status = 500;
    notificationEmailAnswer.body = { error: "boom" };
    const body = await (await fn.fetch(cronRequest(fn))).text();
    expect(body).toContain("auto-cancel email for job job-past: HTTP 500");
  });

  it("an in-app row that fails is a defect, and the email still goes out (the only channel left)", async () => {
    const fn = await load();
    seedPastOpenJob(funded());
    scenario.writeErrors.notifications = { message: "insert failed" };
    const body = await (await fn.fetch(cronRequest(fn))).text();
    expect(body).toContain("auto-cancel notice for job job-past was not written");
    expect(notificationEmails).toHaveLength(1);
  });

  it("Q2399: a HELD job is cancelled only while its card is still held, and the hold's notice state is set only on an uncaptured hold (lh-money-escrow 2026-10-26 #1)", async () => {
    const fn = await load();
    seedPastOpenJob(funded({ payment_status: "held" }));
    scenario.reads.job_card_holds = { rows: [{ state: "authorized" }] };
    await fn.fetch(cronRequest(fn));
    const cancel = scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).status === "cancelled");
    expect(cancel?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "held" });
    const told = scenario.writes.find((w) => w.table === "job_card_holds" && w.op === "update");
    expect(told?.filters.find((f) => f.op === "in" && f.column === "state")?.value).not.toContain("capturing");
    expect(told?.filters.find((f) => f.op === "in" && f.column === "state")?.value).toContain("authorized");
  });

  it("a funded job whose poster is gone sends no email", async () => {
    const fn = await load();
    seedPastOpenJob(funded({ customer_id: null }));
    await fn.fetch(cronRequest(fn));
    expect(notificationEmails).toHaveLength(0);
  });

  it("a cancel that matched no row (someone else moved the job) sends no notice and no email", async () => {
    const fn = await load();
    seedPastOpenJob(funded());
    scenario.writeSelectRows.jobs = [];
    await fn.fetch(cronRequest(fn));
    expect(scenario.writes.filter((w) => w.table === "notifications")).toHaveLength(0);
    expect(notificationEmails).toHaveLength(0);
  });

  it("control: a never-funded job is closed quietly, with no notice and no email", async () => {
    const fn = await load();
    seedPastOpenJob({
      id: "job-draft", title: "Unpaid draft", customer_id: "poster-1", status: "open",
      payment_status: "unpaid", date_needed: lastWeek, expires_at: null, is_group_job: false,
    });
    const res = await fn.fetch(cronRequest(fn));
    expect(res.status).toBe(200);
    expect(scenario.writes.filter((w) => w.table === "notifications")).toHaveLength(0);
    expect(notificationEmails).toHaveLength(0);
  });
});

// ── The class: every "cancel" notification an edge function writes ───────────
//
// Kinds:
//   poster-emailed  goes to the poster about their own job; its file must send
//                   it through send-notification-email (or announceRefund,
//                   which emails).
//   helper          goes to the Helpr (their own notices are a separate
//                   question, not this item's).
//   admin           goes to an admin (support work), not the poster.
//   ops             a Slack/ops alert title (postSlackOpsAlert), not a user notice.
const ROOT = join(__dirname, "..", "..", "..");
const FN_DIR = join(ROOT, "supabase", "functions");

type Kind = "poster-emailed" | "helper" | "admin" | "ops";
const CANCEL_NOTICES: Array<{ file: string; title: string; kind: Kind }> = [
  // JOB-449: auto-expire-jobs' notice is "Your job expired" now (no "cancel" in it); its email is pinned above.
  // create-payment's support refund wrote its own until the audit of 12-25 (MSG-09): notify_on_job_update tells the Helpr.
  // The pay for a cancelled job's time sent to the Helpr (told to the Helpr; owner
  // 2026-10-25: no fee name in its title); its failed transfer (told to an admin).
  { file: "_shared/crewBlockFees.ts", title: "Payment for a cancelled job", kind: "helper" },
  { file: "void-cancelled-payments/index.ts", title: "Payment for a cancelled job", kind: "helper" },
  { file: "void-cancelled-payments/index.ts", title: "Payment for a cancelled job", kind: "helper" },
  { file: "void-cancelled-payments/index.ts", title: "Cancellation fee transfer failed", kind: "admin" },
  { file: "void-cancelled-payments/index.ts", title: "Cancellation fee transfer failed", kind: "admin" },
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "email-templates" || name === "node_modules") continue;
      out.push(...walk(p));
    } else if (name.endsWith(".ts")) out.push(p);
  }
  return out;
}

/**
 * Every literal `title: "...cancel..."` in edge source, with whether it sits in
 * a notifications write (insertNotifications or .from("notifications")) rather
 * than a Slack alert: the nearest preceding call within 12 lines decides.
 */
// Q1917: the write is matched by the const's name, not by being within 16 lines of the title (the old reading still
// called this a notice when the row written was something else).
// @mutate supabase/functions/auto-expire-jobs/index.ts | const noticeLanded = await insertNotifications(supabase, autoCancelNotice); | const noticeLanded = await insertNotifications(supabase, []);
function cancelTitles(): Array<{ file: string; title: string; isNotice: boolean }> {
  const found: Array<{ file: string; title: string; isNotice: boolean }> = [];
  for (const path of walk(FN_DIR)) {
    const code = blankComments(readFileSync(path, "utf8"));
    const lines = code.split("\n");
    lines.forEach((line, i) => {
      const m = /\btitle:\s*["'`]([^"'`]*cancel[^"'`]*)["'`]/i.exec(line);
      if (!m) return;
      const before = lines.slice(Math.max(0, i - 12), i + 1).join("\n");
      const notice = before.lastIndexOf("insertNotifications(");
      const table = before.lastIndexOf('from("notifications")');
      const slack = before.lastIndexOf("postSlackOpsAlert(");
      // A row built as a const first and written later (`const x = { title, ... }; insertNotifications(supabase, x)`).
      // Q1917 (lh-silent-failure review of a94132b78 #4): matched by the const's NAME, so lines or a comment between
      // the const and its write cannot reclassify it; a const handed to postSlackOpsAlert is not a notice.
      const opener = lines.slice(Math.max(0, i - 4), i).reverse().map((l) => /^\s*const\s+(\w+)\s*(?::[^=]+)?=\s*\{\s*$/.exec(l)).find(Boolean);
      const rest = lines.slice(i).join("\n");
      const builtThenWritten = !!opener &&
        new RegExp(`insertNotifications\\([^;]*?\\b${opener[1]}\\b`).test(rest) &&
        !new RegExp(`postSlackOpsAlert\\([^;]*?\\b${opener[1]}\\b`).test(rest);
      found.push({
        file: path.slice(FN_DIR.length + 1),
        title: m[1],
        isNotice: Math.max(notice, table) > slack || builtThenWritten,
      });
    });
  }
  return found;
}

describe("every edge-function cancel notice to a poster is emailed (Q1817 class)", () => {
  const all = cancelTitles();
  const notices = all.filter((t) => t.isNotice);

  it("reads the inventory from source", () => {
    expect(all.length).toBeGreaterThan(20);
    expect(notices.length).toBeGreaterThan(1);
  });

  it("every cancel notice is classified, and every classification still exists (both ways)", () => {
    const key = (t: { file: string; title: string }) => `${t.file} :: ${t.title}`;
    expect(notices.map(key).sort(), "classify each new cancel notice in CANCEL_NOTICES").toEqual(
      CANCEL_NOTICES.filter((c) => c.kind !== "ops").map(key).sort(),
    );
  });

  it("each poster cancel notice's file sends it by email", () => {
    for (const c of CANCEL_NOTICES.filter((n) => n.kind === "poster-emailed")) {
      const code = blankComments(readFileSync(join(FN_DIR, c.file), "utf8"));
      expect(/send-notification-email|announceRefund\(/.test(code), `${c.file} (${c.title}) never emails`).toBe(true);
    }
  });
});
