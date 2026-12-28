/**
 * Audit 12-25: one event, one message, and the message is true.
 *   MSG-01  the back-out email says pay again, or pick a new date, when that is the case
 *   MSG-05  a dispute that pays one Helpr is one email: no "Payout released" beside the settlement's own notice
 *   MSG-06  a cancel whose own notice is emailed does not also send the back-out email
 *   MSG-07  an open Declutter offer has one set of answer reminders
 *   MSG-09  a support refund tells the Helpr once, and never the reason the admin typed
 *   MSG-10  a poster's failed payment is texted with the job, not Earnings
 *   MON-05  a crew member is told their pay is on its way once, and only if it is
 * Read from the effective definitions (the in-place rewrites replayed). Behaviour, on a real Postgres:
 * src/test/pglite/auditMessages1225.pglite.mjs (111 PASS; NEW_MIGRATION=skip: the reported bugs, red).
 *
 * @mutate supabase/migrations/20261226064431_backout_reopens_the_applicants.sql | WHEN j.payment_status = 'failed' THEN 'unpaid' | WHEN false THEN 'unpaid'
 * @mutate supabase/migrations/20261226052718_backout_email_says_what_is_true.sql |   IF v_kind = 'poster_cancelled' AND COALESCE(current_setting('app.cancel_notice_emailed', true), '') = OLD.id::text THEN |   IF false THEN
 * @mutate supabase/migrations/20261226052723_crew_payout_notice_once.sql | AND t.status IN ('pending', 'paid')\n              AND NOT EXISTS ( | AND t.status IN ('pending', 'paid')\n              AND EXISTS (
 * @mutate supabase/migrations/20261226052723_crew_payout_notice_once.sql | c.action IN ('release', 'split') | c.action IN ('release')
 * @mutate supabase/migrations/20261226052718_backout_email_says_what_is_true.sql | AND g.helper_id = v_share.helper_id AND g.helper_confirmed_at IS NOT NULL) THEN | AND g.helper_id = v_share.helper_id AND false) THEN
 * @mutate supabase/migrations/20261226052718_backout_email_says_what_is_true.sql | WHEN 'late' THEN 'Offer declined: pick a new date' | WHEN 'late' THEN 'Offer declined'
 * @mutate supabase/migrations/20261226052722_declutter_answer_reminders_bundles_only.sql | UPDATE public.declutter_bundle_requests b SET reminded_at = now() | UPDATE public.declutter_offers b SET reminded_at = now()
 * @mutate supabase/migrations/20261226052720_must_act_notices_are_emailed.sql |           AND j.is_group_job IS NOT TRUE\n | \n
 * @mutate supabase/functions/_shared/smsPolicy.ts |   if (kind === "payment_problem") return "/posts"; |   if (false) return "/posts";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";
import { smsLinkPath } from "../../supabase/functions/_shared/smsPolicy";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => {
  const s = blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
  expect(s.length, fn).toBeGreaterThan(100);
  return s;
};

describe("one event, one message, and it is true (audit 12-25)", () => {
  it("MSG-01: every sender of the back-out words picks them from the job as it is now", () => {
    expect(body("job_reopen_state")).toContain("WHEN j.payment_status = 'failed' THEN 'unpaid'");
    expect(body("job_reopen_state")).toContain("public.job_offer_cutoff(j.date_needed, j.start_time) <= now() + interval '15 minutes' THEN 'late'");
    // The class: backout_notice_text() on its own always says "open to everyone again" for a reopened job, so it is only
    // asked for the two kinds that never say it: the cancelled job ("Don't go.") and the repost.
    const direct = [...defs].filter(([n]) => !/^backout_notice_text/.test(n))
      .flatMap(([, d]) => [...blankSqlComments(d.stmt).matchAll(/public\.backout_notice_text\(([^,]+),/g)].map((m) => m[1]));
    expect(direct.length).toBeGreaterThan(1);
    expect([...new Set(direct)].sort()).toEqual(["'helper_unconfirmed'", "'poster_cancelled'"]);
    for (const fn of ["record_backout_notice", "sweep_backout_notice_reminders"]) {
      expect(body(fn)).toMatch(/public\.backout_notice_text_now\([^;]*public\.job_reopen_state\(/);
    }
    expect(body("decline_job_offer")).toContain("CASE public.job_reopen_state(v_job_id) WHEN 'unpaid'");
  });

  it("MSG-01: a decline that is too late to rehire keeps a title that texts", () => {
    const titles = [...body("decline_job_offer").matchAll(/THEN '(Offer declined[^']*)'|ELSE '(Offer declined[^']*)'/g)].map((m) => m[1] ?? m[2]);
    expect(titles).toHaveLength(3);
    // sms_kind_for never texts these exact titles (the back-out repeats).
    const quiet = body("sms_kind_for").match(/p_title IN \(('Offer declined'(?:[^()']|'[^']*')*)\) THEN NULL/)?.[1] ?? "";
    expect(quiet).toContain("'Offer expired'");
    for (const t of titles) {
      expect(quiet, t).not.toContain(`'${t}'`);
      expect(noticeInSpanish(t), t).not.toBe(t);
    }
    // The other bell notice for a declined offer reads the job too.
    expect(body("respond_to_direct_offer")).toContain("CASE public.job_reopen_state(id) WHEN 'late'");
  });

  it("MSG-05: whoever holds a settlement claim that silences \"Payout released\" writes its own notice after the flip", () => {
    const b = body("notify_on_payment_escrowed");
    const silenced = b.match(/FROM public\.dispute_settlement_claims c WHERE c\.job_id = NEW\.id AND c\.action IN \(([^)]*)\)/)?.[1] ?? "";
    expect(silenced).toBe("'release', 'split'");
    // Every action that sends a Helpr money inside its claim; 'refund' pays no Helpr, 'sweep' only queues a payout.
    const actions = body("claim_dispute_settlement").match(/_action NOT IN \(([^)]*)\)/)?.[1] ?? "";
    expect(actions).toBe("'release', 'refund', 'split', 'sweep'");
    const pay = blankComments(readFileSync("supabase/functions/create-payment/index.ts", "utf8"));
    const from = pay.indexOf('supabaseAdmin, jobId, "release", user.id');
    const flip = pay.indexOf('payment_status: "released"', from);
    const told = pay.indexOf('title: "Dispute resolved: payment released"', flip);
    const freed = pay.indexOf("\n      await releaseDisputeSettlementClaim(supabaseAdmin, jobId, releaseClaim.claim);", flip);
    expect([from, flip, told, freed].every((i) => i > 0)).toBe(true);
    expect(flip).toBeLessThan(told);
    // The claim is still held when the notice is written, so a late transfer.created cannot slip in between.
    expect(told).toBeLessThan(freed);
    const split = blankComments(readFileSync("supabase/functions/execute-dispute-split/index.ts", "utf8"));
    const splitFlip = split.indexOf('finalPaymentStatus = movedHelperCents > 0 ? "released" : "refunded"');
    const splitTold = split.indexOf("if (job.helper_id && movedHelperCents > 0) {", splitFlip);
    expect(splitFlip).toBeGreaterThan(0);
    expect(splitTold).toBeGreaterThan(splitFlip);
    expect(split.slice(splitTold, splitTold + 1500)).toContain('"Settled as agreed: your share was sent" : "Dispute settled: your share was sent"');
  });

  it("MSG-05: \"Dispute decided\" is not emailed for a one-Helpr job whose payment the settlement will move", () => {
    const b = body("email_jobs_notice");
    const skip = b.match(/IF NEW\.title = 'Dispute decided' AND EXISTS \(([\s\S]*?)\) THEN RETURN NULL; END IF;/)?.[1] ?? "";
    expect(skip).toContain("j.id = NEW.job_id");
    expect(skip).toContain("j.is_group_job IS NOT TRUE");
    // Exactly the states a settlement starts from: any other decision is told only by this email.
    const states = /EXECUTABLE_PAYMENT_STATES = \[([^\]]*)\]/.exec(readFileSync("supabase/functions/execute-dispute-split/index.ts", "utf8"))?.[1] ?? "";
    expect(states).toMatch(/"escrow"/);
    expect(skip).toContain(`j.payment_status IN (${states.replace(/"/g, "'")})`);
    expect(b.indexOf("Dispute decided")).toBeLessThan(b.indexOf("PERFORM public.send_notice_email("));
  });

  it("MSG-06: a crew member who confirmed is never told they had not", () => {
    const b = body("poster_cancel_job");
    const confirmed = b.indexOf("AND g.helper_id = v_share.helper_id AND g.helper_confirmed_at IS NOT NULL) THEN");
    expect(confirmed).toBeGreaterThan(b.indexOf("cancel_fee_payee_frozen(v_share.helper_id)"));
    expect(confirmed).toBeLessThan(b.indexOf("before you confirmed your spot"));
    // Both ID sentences (the single Helpr's and the crew's) say it, and it has Spanish words.
    expect(b.match(/before your ID was verified, so there is no payment for it\. Don''t go\./g)).toHaveLength(2);
    const en = "\"Mow\" was cancelled by the person who posted it before your ID was verified, so there is no payment for it. Don't go.";
    expect(noticeInSpanish(en)).toMatch(/No vaya\.$/);
  });

  it("MSG-06: a function that cancels a job AND writes an emailed cancel notice says so, and the back-out email then stays out", () => {
    const cancellers = [...defs].filter(([, d]) => {
      const s = blankSqlComments(d.stmt);
      return /UPDATE public\.jobs\s+SET status = 'cancelled'/.test(s) && /INSERT INTO public\.notifications/.test(s)
        && /'Job cancelled/.test(s) && /'(payment|job_updates)'/.test(s);
    }).map(([n]) => n).sort();
    expect(cancellers).toEqual(["block_user_and_settle", "cancel_job_after_failed_bank_payment", "poster_cancel_job", "settle_one_off_jobs_for_banned_account"]);
    for (const fn of cancellers) {
      // cancel_job_after_failed_bank_payment writes no back-out notice at all: its own setting stops the trigger.
      expect(body(fn), fn).toMatch(fn === "cancel_job_after_failed_bank_payment"
        ? /set_config\('app\.declutter_seller_fault_cancel', 'on', true\)/ : /set_config\('app\.cancel_notice_emailed', /);
      if (fn !== "cancel_job_after_failed_bank_payment") expect(body(fn), fn).toContain("Don''t go.");
    }
    const rec = body("record_backout_notice");
    const guards = rec.match(/current_setting\('app\.cancel_notice_emailed', true\)/g) ?? [];
    expect(guards.length).toBe((rec.match(/PERFORM public\.send_backout_email\(/g) ?? []).length);
  });

  it("MSG-07: only the bundle request is reminded by declutter_answer_reminders; the offer is sweep_needs_you_reminders'", () => {
    const b = body("declutter_answer_reminders");
    expect(b).toContain("public.declutter_bundle_requests");
    expect(b).not.toContain("declutter_offers");
    expect(body("sweep_needs_you_reminders")).toContain("'Answer the offer'");
    expect(body("sweep_needs_you_reminders")).toContain("'Offer closes soon'");
  });

  it("MSG-09: create-payment writes no 'Job cancelled' row to the Helpr", () => {
    const src = blankComments(readFileSync("supabase/functions/create-payment/index.ts", "utf8"));
    expect(src).toContain('title: "Refund issued"');
    expect(src).not.toContain('title: "Job cancelled"');
    expect(src).not.toContain("was cancelled by support");
    // The one that stays: the database's own, on the same status write.
    expect(body("notify_on_job_update")).toContain("' by our team.'");
  });

  it("MSG-10: the poster's failed payment has its own kind, on the Money switch, outside the daily cap, opening the job", () => {
    const k = body("sms_kind_for");
    expect(k).toContain("p_title IN ('Payment failed', 'Your bank payment failed') THEN 'payment_problem'");
    expect(k.match(/'Payment failed'/g)).toHaveLength(1);
    expect(body("sms_category_of")).toContain("p_kind IN ('money_problem', 'payment_problem') THEN 'money'");
    expect(body("sms_claim_due")).toContain("r.kind NOT IN ('money_problem', 'payment_problem')");
    const job = "3f1b2c4d-0000-4000-8000-00000000000a";
    expect(smsLinkPath("payment_problem", job)).toBe(`/jobs/${job}`);
    expect(smsLinkPath("payment_problem", null)).toBe("/posts");
  });

  it("MON-05: the crew loop asks for a live transfer and no payout notice since it", () => {
    const b = body("notify_on_payment_escrowed");
    const loop = b.slice(b.indexOf("FOR v_member IN"), b.indexOf("LOOP", b.indexOf("FOR v_member IN")));
    expect(loop).toContain("t.helper_id = g.helper_id AND t.status IN ('pending', 'paid') AND NOT EXISTS (");
    expect(loop).toContain("n.title IN ('Payout sent', 'Payout released') AND n.created_at >= t.created_at");
    // The two titles are the ones the payout run and this trigger write.
    expect(readFileSync("supabase/functions/process-scheduled-payouts/index.ts", "utf8")).toContain('title: "Payout sent",');
  });
});
