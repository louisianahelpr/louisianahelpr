/**
 * BDQ-05: every title a notice email can carry has a place in public.email_queue_rule.
 *
 * An email can wait for days when our sender is down. "2 hours left to choose a pickup" is filed under Declutter sales,
 * like a receipt, so it would have gone out up to 7 days late. The rule now ends a notice by its title, and this reads
 * every title the code can email (helpers/emailTitles.ts) and fails on one that nobody has placed.
 *
 * If "every title has a place" fails: does the notice stop helping at some moment? Add its title to that group in the
 * newest email_queue_rule. If not, add it to src/test/fixtures/emailTitlesWithoutAnEnd.json: it then waits as its type
 * does (money 7 days, other news 3 days, job matches and price drops 1 day).
 *
 * @mutate supabase/migrations/20261228165901_homes_emergency_email_goes_first.sql |     IF v_label = 'notification_job_updates' AND v_title = 'Emergency at your rental' THEN |     IF v_title = 'Emergency at your rental' THEN
 * @mutate supabase/migrations/20261228165901_homes_emergency_email_goes_first.sql | WHEN v_title IN ('Pay soon to keep your item', | WHEN v_title IN (
 * @mutate supabase/migrations/20261228165901_homes_emergency_email_goes_first.sql |                        '2 hours left to check out', '2 hours left to choose a pickup', |                        '2 hours left to check out',
 * @mutate supabase/migrations/20261228165901_homes_emergency_email_goes_first.sql |  OR v_title LIKE '% has arrived' |
 * @mutate supabase/migrations/20261228172854_email_ends_for_crew_notices.sql |  OR v_title LIKE '%Is % at the door?' |
 * @mutate src/test/helpers/emailTitles.ts |   for (const [t, by] of sqlTitles(root)) if (!out.has(t)) out.set(t, [...by][0]); |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { emailTitles } from "./helpers/emailTitles";
import { sqlLits } from "./helpers/noticeEmailList";

const ROOT = resolve(__dirname, "../..");
const WITHOUT_AN_END: string[] = JSON.parse(readFileSync(join(ROOT, "src/test/fixtures/emailTitlesWithoutAnEnd.json"), "utf8"));

const rule = blankSqlComments(effectiveDefs(join(ROOT, "supabase/migrations")).get("email_queue_rule")?.stmt ?? "");
const ends = /v_ends := CASE([\s\S]*?)\n\s*END;/.exec(rule)?.[1] ?? "";
/** Each group of the rule: its end, its exact titles and its patterns. */
const groups = [...ends.matchAll(/WHEN ([\s\S]*?)\n\s*THEN '([^']+)'/g)].map((m) => ({
  end: m[2],
  titles: [...m[1].matchAll(/v_title IN \(((?:[^()']|'[^']*')*)\)/g)].flatMap((x) => sqlLits(x[1])),
  likes: [...m[1].matchAll(/v_title LIKE ('(?:[^']|'')*')/g)].map((x) =>
    new RegExp(`^${sqlLits(x[1])[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`)),
}));
/** The first group that takes the title, as CASE does. A run-time part ("…") is somebody's name here. */
const endOf = (title: string): string | null => {
  const t = title.replace(/\u2026/g, "Ann S.");
  return groups.find((g) => g.titles.includes(t) || g.likes.some((re) => re.test(t)))?.end ?? null;
};
const found = emailTitles(ROOT);

describe("a notice email knows when it stops helping", () => {
  it("reads the rule and the code (floor)", () => {
    expect(groups.map((g) => g.end)).toEqual(["start", "1 hour", "2 hours", "3 hours", "12 hours", "24 hours"]);
    expect(found.size).toBeGreaterThan(600);
    for (const t of ["Pay soon to keep your item", "Pickup coming up", "Confirm you'll be back today", "New message from \u2026", "Refund issued: \u2026", "\u2026 accepted your offer", "Your order is ready"]) {
      expect(found.has(t), t).toBe(true);
    }
  });

  it("every title has a place", () => {
    const placed = new Set(WITHOUT_AN_END);
    const missing = [...found].filter(([t]) => endOf(t) === null && !placed.has(t)).map(([t, by]) => `${t}  (${by})`);
    expect(missing, "a new title: when does it stop helping? See the top of this file").toEqual([]);
  });

  it("no title is in two places, and neither list names one that is gone", () => {
    expect(WITHOUT_AN_END.filter((t) => endOf(t) !== null), "also has an end in email_queue_rule").toEqual([]);
    expect(WITHOUT_AN_END.filter((t) => !found.has(t)), "no code writes this title any more").toEqual([]);
    const listed = groups.flatMap((g) => g.titles);
    expect(listed.filter((t) => !found.has(t)), "email_queue_rule names a title no code writes").toEqual([]);
    expect(listed.filter((t, i) => listed.indexOf(t) !== i), "in two groups").toEqual([]);
  });

  it("a title that names its own time has an end", () => {
    const timed = WITHOUT_AN_END.filter((t) => /\b(\d+ (hours?|minutes)|today|tonight|tomorrow|coming up|closes soon|due soon|pay soon)\b/i.test(t));
    // A legal month and a permit's own date: they are still true days later.
    expect(timed).toEqual(["Deposit return due soon"]);
  });

  it.each([
    ["Pay soon to keep your item", "1 hour"], ["2 hours left to choose a pickup", "2 hours"], ["2 hours left to check out", "2 hours"],
    ["It's on the porch: pick it up today", "12 hours"], ["Pickup coming up", "12 hours"], ["Confirm you'll be back today", "12 hours"],
    ["Reserved for you: check out in 24 hours", "24 hours"], ["It's yours: pick a pickup time", "24 hours"],
    ["Still on for tomorrow?", "start"], ["Ann S. confirmed the job", "start"], ["Mow the lawn: Ann S. is on the way", "3 hours"],
    ["Your Helpr can't get to you", "24 hours"], ["Your item is on its way", "12 hours"], ["The seller says you didn't come", "24 hours"],
    ["Is Ann S. at the door?", "3 hours"], ["Your crew comes today", "start"], ["Ann S. finished their part", "24 hours"], ["Back on your job today", "12 hours"],
    ["The shop says you didn't come", "24 hours"], ["No pickup time was open", null],
    ["Payment received", null], ["Your payout was sent", null], ["Job cancelled", null],
    ["Last day for your listing", "12 hours"], ["The tenant can't do that time", "24 hours"], ["Your listing ends soon", null],
    ["Order due today", "12 hours"], ["Last day for the ready photo", "12 hours"], ["Your order is for tomorrow", "24 hours"],
    ["This order isn't marked ready", "24 hours"], ["Order refunded", null], ["Declutter handover quiet 60 days", null],
  ])("%s: %s", (title, end) => expect(endOf(title)).toBe(end));

  it("a rental emergency comes before everything and is never dropped quietly (HOM-03)", () => {
    // The title the database really writes; its place in the queue is proven in emailQueueOutage.pglite.mjs, section 10.
    expect(found.has("Emergency at your rental")).toBe(true);
    // The worker names the same two marks.
    expect(readFileSync(join(ROOT, "supabase/functions/process-email-queue/index.ts"), "utf8"))
      .toContain("(payload.label || payload.template_name) === 'notification_job_updates' && payload.notice?.title === 'Emergency at your rental'");
    const first = /IF v_label = 'notification_job_updates' AND v_title = 'Emergency at your rental' THEN\s+RETURN QUERY SELECT -1, [^;]*, 'dead'::text;\s+RETURN;/.exec(rule);
    expect(first).not.toBeNull();
    expect(first!.index).toBeLessThan(rule.indexOf("v_ends := CASE"));
  });
});
