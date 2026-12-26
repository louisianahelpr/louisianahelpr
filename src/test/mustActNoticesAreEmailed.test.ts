/**
 * Audit 12-25, MSG-04, MSG-05 and MSG-13: a notice that asks a member to act on money, or says how a dispute or a
 * suspension went, is emailed. 12 of 287 members had a device that gets a push, so the bell alone told almost nobody.
 *
 * THE CLASS: every title of that kind that a sender writes (edge functions, and every live SQL function that inserts a
 * notification) is matched by jobs_notice_email_type, or is in NOT_EMAILED_HERE with the reason. Both lists are exact, so
 * a new "… didn't go through" notice fails here until someone decides. The same titles must have Spanish words
 * (MSG-14), because the email and the bell read noticeEs.ts.
 *
 * Behaviour (one email per notice, on its own switch): src/test/pglite/auditMessages1225.pglite.mjs.
 *
 * @mutate supabase/migrations/20261226052720_must_act_notices_are_emailed.sql | p_title IN ('Payment failed', 'Your bank payment failed') THEN p_type | p_title IN ('Payment failed') THEN p_type
 * @mutate supabase/migrations/20261226052720_must_act_notices_are_emailed.sql | p_title LIKE 'Dispute resolved%' OR  |
 * @mutate supabase/migrations/20261226052720_must_act_notices_are_emailed.sql | p_title LIKE 'Account suspended for % days' | p_title LIKE 'Account suspended for ever'
 * @mutate supabase/functions/_shared/noticeEs.ts | ["Payment failed", "El pago no se pudo hacer"], | ["Payment failed.", "El pago no se pudo hacer"],
 * @mutate supabase/functions/_shared/noticeEs.ts | was cancelled because the other person on it can no longer use Louisiana Helpr. Don't go.", " | was cancelled because the person who posted it can no longer use Louisiana Helpr. Don't go.", "
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { noticeEmailBranches, sqlLits } from "./helpers/noticeEmailList";
import { sqlProducers } from "./helpers/notificationProducers";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const defs = effectiveDefs("supabase/migrations");
const branches = noticeEmailBranches(defs);
const emailed = (title: string) => branches.some((b) => b.titles.includes(title) || b.likes.some((re) => re.test(title)));

/** A title that asks for something about money, or gives an outcome the member has to hear. */
const MUST = /didn't go through|\bfailed\b|couldn't|account needs attention|payout wasn't approved|payment needed|isn't booked|^Confirm your card|^Tap to pay|account required|^Dispute (?:resolved|settled|decided|closed)|^Settled as|will decide this dispute|(?:suspended|restricted) for/i;

/** Decided: these do not email from this list, and why. */
const NOT_EMAILED_HERE: Record<string, string> = {
  "We couldn't send your payout": "_payoutFailedNotice.ts posts it to send-notification-email itself; twice would be two emails",
  "Payout account required": "written once a day while the job waits; payout-setup-reminders already emails the same ask on its own schedule",
  "Offer expired: payment needed": "the back-out email (record_backout_notice) says the same thing for one Helpr; the crew's has its own title",
  "Offer declined: payment needed": "the back-out email says the same thing (decline_job_offer's own UPDATE sends it)",
  "Your Helpr couldn't finish": "the back-out email tells the poster their Helpr cancelled (helper_abort_job's own UPDATE sends it)",
};

/** Titles only admins get: never on a member's email list. */
const ADMIN = /admin_alert|\/admin/;

function edgeTitles(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { if (!/^_test/.test(e.name)) walk(p); continue; }
      if (!/\.ts$/.test(e.name) || /test/.test(e.name)) continue;
      const src = blankComments(readFileSync(p, "utf8"));
      const add = (block: string) => {
        if (ADMIN.test(block)) return;
        for (const t of block.matchAll(/\btitle:\s*([^\n]+(?:\n\s*[?:][^\n]+)*)/g)) {
          for (const lit of t[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)) if (MUST.test(lit[1])) out.set(lit[1], p);
        }
      };
      // The object each notification write is given: up to the call's closing "})" (or "}]").
      for (const m of src.matchAll(/insertNotifications\(|\.from\(\s*["']notifications["']\s*\)\s*\.insert\(|\bnotices\.push\(|\bnotifyHelprVisitUnbooked\(/g)) {
        const rest = src.slice(m.index! + m[0].length);
        // `insertNotifications(client, rows);` gives no object here: it ends at the statement.
        const end = Math.min(...[rest.search(/\}\s*,?\s*\)|\}\s*\]/), rest.search(/;\n/)].filter((i) => i >= 0), 1500);
        add(rest.slice(0, end));
      }
      // Titles kept in a constant or a copy table: NEEDS_ATTENTION_TITLE, CARD_HOLD_COPY.failedTitle.
      if (!/slack|ops-alert/i.test(e.name)) {
        for (const m of src.matchAll(/(?:\b[A-Z_]+_TITLE\s*=|\b\w+Title:)\s*"((?:[^"\\]|\\.)*)"/g)) if (MUST.test(m[1])) out.set(m[1], p);
      }
    }
  };
  walk("supabase/functions");
  return out;
}

function sqlTitles(): Map<string, string> {
  const out = new Map<string, string>();
  // The strike ladders hand their titles to apply_consequence_ladder as jsonb, so they insert nothing themselves.
  const names = new Set([...sqlProducers(process.cwd()), "message_violation_ladder", "apply_job_denial_consequence", "apply_cancellation_violation_consequence"]);
  for (const fn of names) {
    for (const t of sqlLits(blankSqlComments(defs.get(fn)?.stmt ?? ""))) {
      // A title: starts with a capital (or a sign), is short, and is not a sentence.
      if (t.length <= 60 && t === t.trim() && /^(?:[A-Z]|⛔)/.test(t) && !/[.%"]$|%s/.test(t) && MUST.test(t)) out.set(t, fn);
    }
  }
  return out;
}

/** Written by SQL to admins, or not a notice title at all (an audit or error line). */
const NOT_A_MEMBER_TITLE = new Set([
  "A sold Declutter listing failed its check", // declutter_record_ai_check: every admin
  "Chargeback WON — paying the Helpr back FAILED", // chargeDisputeClosed.ts: every admin
]);

const found = new Map([...edgeTitles(), ...sqlTitles()].filter(([t]) => !NOT_A_MEMBER_TITLE.has(t)));

describe("a notice the member must act on, or an outcome, is emailed (audit 12-25)", () => {
  it("reads the matcher and the senders", () => {
    expect(branches.length).toBeGreaterThan(20);
    expect(found.size).toBeGreaterThan(24);
    for (const t of ["Payment failed", "Your card hold didn't go through", "Dispute resolved", "Account suspended for 7 days", "⛔ Account restricted for 7 days"]) {
      expect([...found.keys()]).toContain(t);
    }
  });

  it("MSG-04, MSG-05, MSG-13: every such title is emailed, or says why not", () => {
    const missing = [...found].filter(([t]) => !emailed(t) && !(t in NOT_EMAILED_HERE)).map(([t, where]) => `${t}  (${where})`);
    expect(missing, "add the title to jobs_notice_email_type, or to NOT_EMAILED_HERE with the reason").toEqual([]);
  });

  it("the not-emailed list is exact", () => {
    for (const t of Object.keys(NOT_EMAILED_HERE)) {
      expect([...found.keys()], `${t} is still sent`).toContain(t);
      expect(emailed(t), `${t} is emailed now: take it off the list`).toBe(false);
    }
  });

  it("the words of these notices are Spanish too, as the senders write them", () => {
    // The sender's own text, so a reworded notice fails here instead of going out in English.
    const ban = blankSqlComments(defs.get("settle_one_off_jobs_for_banned_account")?.stmt ?? "");
    const gone = /v_gone CONSTANT text := '([^']+)'/.exec(ban)?.[1] ?? "";
    expect(gone).toMatch(/can no longer use Louisiana Helpr$/);
    const fill = (t: string) => t.replace("%s", "Mow the yard").replace("%s", gone).replace("%s", "18.00");
    const fromBan = sqlLits(ban).filter((t) => /^"%s" was cancelled because %s\. Don't go\./.test(t)).map(fill);
    expect(fromBan).toHaveLength(3);
    const failedPay = sqlLits(blankSqlComments(defs.get("cancel_job_after_failed_bank_payment")?.stmt ?? ""));
    const lead = failedPay.find((t) => t.startsWith('"%s" was cancelled because the payment for it')) ?? "";
    const middles = failedPay.filter((t) => /^ Please (?:stop|don't start) work on it\.$/.test(t));
    expect(middles).toHaveLength(2);
    const payout = readFileSync("supabase/functions/stripe-webhook/handlers/_payoutFailedNotice.ts", "utf8")
      + readFileSync("supabase/functions/stripe-webhook/handlers/payoutFailed.ts", "utf8");
    const payouts = [...payout.matchAll(/`(Your (?:payout of )?\$\{usd\}[^`]*)`/g)].map((m) => m[1].replace("${usd}", "$1,030.50"));
    expect(payouts).toHaveLength(3);
    const all = [...fromBan, ...middles.map((m) => lead.replace("%s", "Mow the yard").replace("%s", m)), ...payouts,
      'The dispute on "Mow the yard" is settled with no refund to you for this job. Tap to read our decision.', "Your account is paused for 7 days"];
    expect(all.filter((t) => noticeInSpanish(t) === t)).toEqual([]);
    for (const t of all) expect(noticeInSpanish(t)).not.toMatch(/—|\{/);
  });

  it("MSG-14: every such title has Spanish words", () => {
    expect([...found.keys()].filter((t) => noticeInSpanish(t) === t)).toEqual([]);
  });
});
