/**
 * Audit 12-25, MSG-11: no message a member reads has an em dash (owner's wording rule: plain, like a real person).
 *
 * THE CLASS, read from the senders themselves:
 *   - every string in the email templates;
 *   - every notice an edge function writes (the object given to insertNotifications / .from("notifications").insert, and
 *     the shared copy modules), unless it goes to admins;
 *   - every string literal in a live SQL function that writes a notification or raises a HINT the app shows.
 * SQL functions whose dashes only admins or logs see are named in ADMIN_ONLY_SQL, exactly both ways.
 *
 * @mutate supabase/migrations/20261226052717_member_notices_without_dashes.sql | $q$'Warning: keep it on Helpr'$q$ | $q$'Warning — keep it on Helpr!'$q$
 * @mutate supabase/functions/_shared/email-templates/notification.tsx |       - {SIGNOFF} |       — {SIGNOFF}
 * @mutate supabase/functions/create-payment/index.ts | title: "Dispute resolved: payment released", | title: "Dispute resolved — payment released",
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { sqlProducers } from "./helpers/notificationProducers";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs("supabase/migrations");

/** Live SQL functions that write notices and still have a dash: only admins, Slack or the error log read those words. */
const ADMIN_ONLY_SQL: Record<string, string> = {
  apply_message_scan_consequence: "the fraud flag's own details, not the notice",
  auto_escalate_reports: "admins: 'User flagged — 3+ reports'",
  detect_stuck_payments: "admins: stuck payment",
  helper_abort_job: "the strike's own record, not a notice: 'Abandoned a job in progress: \"…\" — why'",
  report_continue_day_missed: "the Slack line 'Job stalled — nobody marked it done'",
  rpc_supersede_dispute_decision: "errors on the admin dispute screen",
  sweep_idv_review_waiting: "admins: waiting over 24 hours",
};
/** Raise a HINT or hand their titles to a ladder instead of inserting a row themselves. */
const ALSO_READ = ["message_violation_ladder", "apply_job_denial_consequence", "apply_cancellation_violation_consequence", "apply_to_job",
  "search_profiles_by_name", "helper_cancel_booking"];

const dashedSql = [...new Set([...sqlProducers(process.cwd()), ...ALSO_READ])]
  .filter((fn) => [...blankSqlComments(defs.get(fn)?.stmt ?? "").matchAll(/'((?:[^']|'')*)'/g)].some((m) => m[1].includes("—"))).sort();

function files(dir: string, re: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return /^_test/.test(e.name) ? [] : files(p, re);
    return re.test(e.name) && !/test/.test(e.name) ? [p] : [];
  });
}

describe("no em dash in a member's message (audit 12-25, MSG-11)", () => {
  it("SQL notices: the only dashes left are ones no member reads", () => {
    expect(sqlProducers(process.cwd()).length).toBeGreaterThan(60);
    expect(dashedSql).toEqual(Object.keys(ADMIN_ONLY_SQL).sort());
  });

  it("email templates: none at all", () => {
    const tpl = files("supabase/functions/_shared/email-templates", /\.tsx?$/);
    expect(tpl.length).toBeGreaterThan(12);
    const hits = tpl.flatMap((p) => blankComments(readFileSync(p, "utf8")).split("\n")
      .flatMap((l, i) => (l.includes("—") ? [`${p}:${i + 1} ${l.trim().slice(0, 100)}`] : [])));
    expect(hits).toEqual([]);
  });

  it("notices edge functions write: none that goes to a member", () => {
    let n = 0;
    const hits: string[] = [];
    for (const p of files("supabase/functions", /\.ts$/)) {
      const src = blankComments(readFileSync(p, "utf8"));
      for (const m of src.matchAll(/insertNotifications\(|\.from\(\s*["']notifications["']\s*\)\s*\.insert\(|\bnotifyUser\(/g)) {
        const rest = src.slice(m.index! + m[0].length);
        const end = Math.min(...[rest.search(/\}\s*,?\s*\)/), rest.search(/\)?;\n/)].filter((i) => i >= 0), 2500);
        const block = rest.slice(0, end);
        n++;
        if (/admin_alert|\/admin|adminId|admins?\.map|roles/.test(block)) continue;
        if (block.includes("—")) hits.push(`${p}:${src.slice(0, m.index!).split("\n").length} ${block.replace(/\s+/g, " ").slice(0, 160)}`);
      }
    }
    expect(n).toBeGreaterThan(80);
    expect(hits).toEqual([]);
  });

  it("the shared copy modules: none", () => {
    const COPY = ["welcomeEmail", "comeBackEmail", "cardHoldCopy", "smsPolicy", "reviewNagCopy", "refundNotice", "disputeDecisionNotice", "payDelayNotice", "notification-templates"];
    for (const c of COPY) {
      const src = blankComments(readFileSync(`supabase/functions/_shared/${c}.ts`, "utf8"));
      const strings = [...src.matchAll(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*'/g)].map((m) => m[0]);
      expect(strings.length, c).toBeGreaterThan(0);
      expect(strings.filter((s) => s.includes("—")), c).toEqual([]);
    }
    // stalledCompletion also holds the admin queue's words.
    const stalled = blankComments(readFileSync("supabase/functions/_shared/stalledCompletion.ts", "utf8"));
    expect(stalled.split("\n").filter((l) => l.includes("—") && !/STALLED_ADMIN_TITLE|Escrow is still held/.test(l))).toEqual([]);
  });
});
