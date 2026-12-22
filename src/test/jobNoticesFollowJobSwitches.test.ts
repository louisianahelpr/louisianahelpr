/**
 * JOB NOTICES FOLLOW THE JOB SWITCHES (list #17, audit E2 #2 and #3).
 *
 * The bug: a Helpr cancelling, an offer declined or expired, a dispute and "hasn't confirmed yet" were type 'warning',
 * so the System alerts switch silenced them while their email followed Job updates. A hire offer was type 'info'
 * (Work status) while a direct offer was 'new_offers' (Job offers). The behaviour is proved in
 * src/test/pglite/jobNoticesFollowJobSwitches.pglite.mjs; these are the anchors, built from the newest definitions.
 *
 * @mutate supabase/migrations/20261208013948_job_cancelled_follows_job_switch.sql | 'Your Helpr cancelled', 'Your Helpr didn''t confirm', 'Offer declined', | 'Your Helpr didn''t confirm', 'Offer declined',
 * @mutate supabase/migrations/20261221203040_jobs_deadline_reminders.sql | WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Job disputed') THEN 'dispute' | WHEN p_type = 'warning' AND p_title IN ('A dispute was opened', 'Job disputed') THEN 'dispute'
 * @mutate supabase/migrations/20261221203040_jobs_deadline_reminders.sql | WHEN p_type = 'job_updates' AND p_title IN ('Offer declined', 'Offer expired', | WHEN p_type = 'job_updates' AND p_title IN ('Offer never',
 * @mutate supabase/functions/_shared/notification-templates.ts |         type: "new_offers",\n        link: jobPage(f), |         type: "info",\n        link: jobPage(f),
 * @mutate src/components/notificationPanel/quickActions.ts |   if (n.title === "Your Helpr cancelled") { |   if (n.type === "warning" && n.title === "Your Helpr cancelled") {
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const MIG_DIR = resolve(ROOT, "supabase/migrations");
const migrations = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort().map((f) => blankSqlComments(readFileSync(resolve(MIG_DIR, f), "utf8")));

function newest(re: RegExp): string {
  let found = "";
  for (const sql of migrations) for (const m of sql.matchAll(re)) found = m[0];
  return found;
}
const titlesIn = (sql: string): string[] => [...sql.matchAll(/'((?:[^']|'')+)'/g)].map((m) => m[1].replace(/''/g, "'"));

const trigger = newest(/CREATE\s+TRIGGER\s+aa_notifications_job_notice_type\b[^;]*;/gi);
// The 'warning' title list (the back-out notices), read up to its closing parenthesis.
const movedFrom = trigger.search(/NEW\.title IN \(/);
const moved = titlesIn(trigger.slice(movedFrom, trigger.indexOf(")", movedFrom)));
// JOB-550: titles moved one by one (NEW.title = '...'), e.g. every 'warning' or 'info' "Job cancelled".
const movedOne = [...blankSqlComments(trigger).matchAll(/NEW\.title = '((?:[^']|'')+)'/g)].map((m) => m[1].replace(/''/g, "'"));
// The newest match_type given to the job_cancelled reminder: its seed row, or a later UPDATE ... WHERE kind = 'job_cancelled'.
const cancelledReminderType = (() => {
  let found = "";
  const re = /\('job_cancelled',[^\n]*?\b(?:true|false),\s*NULL,\s*'(\w+)'|SET match_type = '(\w+)'\s+WHERE kind = 'job_cancelled'/g;
  for (const sql of migrations) for (const m of sql.matchAll(re)) found = m[1] ?? m[2];
  return found;
})();
// The three-argument form writes the titles; the visit form (JOB-419) wraps it and changes only the message.
const backoutText = newest(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.backout_notice_text\s*\(\s*p_kind text,\s*p_actor text,\s*p_title text\s*\)[\s\S]*?AS\s+(\$[A-Za-z_]*\$)[\s\S]*?\1/gi);
const smsKind = newest(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.sms_kind_for\s*\([\s\S]*?AS\s+(\$[A-Za-z_]*\$)[\s\S]*?\1/gi).replace(/\s+/g, " ");

describe("job notices follow the job switches (#17)", () => {
  it("the trigger reads warning rows and files them under job_updates, ahead of the triggers that read the type", () => {
    expect(trigger).toMatch(/BEFORE\s+INSERT/i);
    expect(trigger).toMatch(/NEW\.type = 'warning'/);
    // Fires by name: 'aa_' sorts ahead of suppress_exact_duplicate_notification and trg_notifications_reminder_choice.
    expect("aa_notifications_job_notice_type" < "suppress_exact_duplicate_notification").toBe(true);
    expect(moved.length).toBeGreaterThan(5);
    const body = newest(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.notifications_job_notice_type\s*\([\s\S]*?AS\s+(\$[A-Za-z_]*\$)[\s\S]*?\1/gi);
    expect(body).toMatch(/NEW\.type := 'job_updates'/);
  });

  it("every back-out title the poster reads is moved; a new one fails here", () => {
    const whens = [...backoutText.matchAll(/WHEN '(\w+)' THEN '((?:[^']|'')+)'/g)].map((m) => m[2].replace(/''/g, "'"));
    const titles = [...new Set(whens)].filter((t) => /^(Offer|Your Helpr)\b/.test(t));
    expect(titles.length).toBeGreaterThan(3);
    expect(titles.filter((t) => !moved.includes(t))).toEqual([]);
  });

  it("the always-on reminders keep the type job_reminder_types matches them on", () => {
    // JOB-550 (12-07): "Job cancelled" is moved to job_updates, so its always-on reminder row is matched there.
    expect(movedOne).toContain("Job cancelled");
    expect(cancelledReminderType).toBe("job_updates");
    expect([...moved, ...movedOne]).not.toContain("Job reposted");
  });

  it("moving a notice changes no text: disputes and cancellations still text, the quiet ones get an explicit NULL", () => {
    expect(smsKind).toContain("WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Job disputed') THEN 'dispute'");
    expect(smsKind).toContain("WHEN p_type IN ('warning', 'job_updates') AND p_title = 'Your Helpr cancelled' THEN 'job_cancelled'");
    const quiet = smsKind.indexOf("WHEN p_type = 'job_updates' AND p_title IN ('Offer declined', 'Offer expired'");
    const catchAll = smsKind.indexOf("WHEN p_type IN ('job_updates', 'job_update', 'work_status', 'expired') AND p_job_id IS NOT NULL");
    expect(quiet).toBeGreaterThan(0);
    expect(catchAll).toBeGreaterThan(quiet);
    const quietTitles = titlesIn(smsKind.slice(quiet, smsKind.indexOf("THEN NULL", quiet)));
    for (const t of moved.filter((x) => !["Your Helpr cancelled", "A dispute was opened", "Job disputed"].includes(x))) expect(quietTitles).toContain(t);
  });

  it("a hire offer follows the switch a direct offer follows, and still texts", () => {
    const src = blankComments(readFileSync(resolve(ROOT, "supabase/functions/_shared/notification-templates.ts"), "utf8"));
    const offer = src.slice(src.indexOf("job_offer: {"), src.indexOf("application_declined: {"));
    expect(offer).toContain('title: "New job offer"');
    expect(offer).toContain('type: "new_offers"');
    expect(smsKind).toContain("WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer', '📋 New job offer!') THEN 'job_offer'");
  });

  it("the bell keeps its pill on a moved cancellation, matched by title whatever its type", () => {
    // F486 (audit 11-10): the pill moved to quickActions.ts. JOB-409 (audit 12-03): the poster's "Your Helpr cancelled"
    // keeps a pill by title, whatever its type, but it is "See applicants" (the job is open again and still paid for),
    // never a new post. The live titles: helper_cancel_booking's 'Your Helpr cancelled' (warning) and
    // auto-expire-jobs' 'Job auto-cancelled' (job_updates).
    const panel = blankComments(readFileSync(resolve(ROOT, "src/components/notificationPanel/quickActions.ts"), "utf8"));
    expect(panel).toContain('if (n.title === "Your Helpr cancelled") {');
    expect(panel).toContain('if (n.title === "Your job expired" || n.title === "Job auto-cancelled") {');
    expect(panel).not.toContain('includes("auto-cancel")');
  });
});
