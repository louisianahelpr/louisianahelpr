/**
 * scripts/audit/function-body-drift.mjs — the nightly check that prod RUNS the
 * body the newest migration defines (db-drift-detect.yml). The live half needs
 * prod; this pins the parser and the classification against the repo's own
 * migrations, and proves the check goes red on the 2026-09-15 defect: prod's
 * report_helper_no_show was an OLDER migration's body (20260914215112, applied
 * after 20260915044137), while every repo guard read the newest file.
 */
// Proven able to fail 2026-09-20: blinding the parser to `--` comments makes
// it read a commented-out CREATE FUNCTION as a definition, and the guard reds.
// @mutate scripts/audit/function-body-drift.mjs | return text.slice(lineStart, index).includes("--"); | return false;
// Proven able to fail 2026-09-26 (issue #1802): without the rewrite replay the
// detector expects the pre-rewrite bodies, and the parity and copy tests red.
// @mutate scripts/audit/function-body-drift.mjs | const body = pgRegexpReplace(v.body, e.pattern, e.replacement, e.flags); | const body = v.body;
// Proven able to fail 2026-12-28: read off the raw text, a row with a comment inside is left out and nothing says so.
// @mutate scripts/audit/function-body-drift.mjs | parseRewriteTuples(text, blankSqlComments(text), file) | parseRewriteTuples(text)
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import {
  diffFunctions,
  expectedFunctions,
  extractFunctionEvents,
  linkNormalize,
  loadBaseline,
  normalizeBody,
  normalizeSignature,
  // @ts-expect-error — plain .mjs script, no type declarations
} from "../../scripts/audit/function-body-drift.mjs";

type Exp = {
  name: string;
  sig: string;
  state: string;
  body: string;
  md5: string;
  lmd5: string;
  version: string;
  history: Set<string>;
  rewrites: string[];
};

/** A prod that runs exactly what the migrations say. */
function perfectProd(expected: Map<string, Exp>) {
  return [...expected.values()]
    .filter((e) => e.state === "defined")
    .map((e) => ({ proname: e.name, sig: e.sig.split(",").filter(Boolean).join(", "), md5: e.md5, nmd5: e.md5, lmd5: e.lmd5 }));
}

describe("function-body drift — parser", () => {
  it("normalises signatures the way pg's oidvectortypes prints them", () => {
    expect(normalizeSignature("p_job_id uuid, p_lat numeric DEFAULT NULL::numeric, p_lng numeric DEFAULT NULL")).toBe("uuid,numeric,numeric");
    expect(normalizeSignature("p_until timestamptz, OUT ok boolean, VARIADIC p_ids int[]")).toBe("timestamp with time zone,integer[]");
    expect(normalizeSignature("p_tiers text[] DEFAULT ARRAY['plus'::text, 'elite'::text], p_limit int -- page, size\n")).toBe("text[],integer");
    expect(normalizeSignature("")).toBe("");
  });

  it("reads creates (qualified or not), skips commented and other-schema ones, and drops by signature", () => {
    const sql = [
      "-- CREATE OR REPLACE FUNCTION public.commented(x int) RETURNS int AS $$ SELECT 1 $$;",
      "CREATE OR REPLACE FUNCTION public.a(p uuid) RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$;",
      "CREATE FUNCTION b() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;",
      "DROP FUNCTION IF EXISTS public.a(uuid);",
      "DROP FUNCTION c;",
    ].join("\n");
    const ev = extractFunctionEvents(sql);
    expect(ev.map((e: { kind: string; name: string; sig: string | null }) => `${e.kind}:${e.name}(${e.sig})`)).toEqual([
      "create:a(uuid)",
      "create:b()",
      "drop:a(uuid)",
      "drop:c(null)",
    ]);
    expect(ev[0].body).toBe(" SELECT 1 ");
  });

  it("comment and whitespace differences are not drift; link literals rewritten in place are not drift", () => {
    expect(normalizeBody("BEGIN\n  -- why\n  RETURN 1;\nEND")).toBe(normalizeBody("BEGIN RETURN 1; END"));
    expect(linkNormalize("VALUES (x, '/posts')")).toBe(linkNormalize("VALUES (x, '/posts?job=' || v_job.id::text)"));
    expect(linkNormalize("IF v_arrived THEN RAISE")).not.toBe(linkNormalize("IF v_done THEN RAISE"));
  });
});

describe("function-body drift — against the repo's migrations", () => {
  const expected = expectedFunctions() as Map<string, Exp>;

  it("inventories the migrations (a broken parser must not pass vacuously)", () => {
    const defined = [...expected.values()].filter((e) => e.state === "defined");
    expect(defined.length).toBeGreaterThan(250);
    expect(expected.get("report_helper_no_show(uuid)")?.state).toBe("defined");
    expect(expected.get("mark_helper_arrival(uuid,numeric,numeric)")?.state).toBe("defined");
    expect(expected.get("reject_pending_job(uuid,text)")?.state).toBe("dropped");
  });

  it("a prod that runs the newest body everywhere is clean", () => {
    expect(diffFunctions(expected, perfectProd(expected), {})).toEqual([]);
  });

  it("RED on the exact 2026-09-15 defect: report_helper_no_show running an OLDER migration's body", () => {
    const exp = expected.get("report_helper_no_show(uuid)")!;
    const older = [...exp.history].find((h) => h !== exp.md5)!;
    expect(older).toBeTruthy();
    const prod = perfectProd(expected).map((r) =>
      r.proname === "report_helper_no_show" ? { ...r, md5: "live", nmd5: older, lmd5: "older" } : r,
    );
    const drift = diffFunctions(expected, prod, {});
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({ key: "report_helper_no_show(uuid)", kind: "stale" });
  });

  it("also red on a hand-patched body, a missing function, and a dropped one still live", () => {
    const prod = perfectProd(expected)
      .filter((r) => r.proname !== "mark_helper_arrival")
      .map((r) => (r.proname === "enforce_jobs_arrival_integrity" ? { ...r, md5: "x", nmd5: "hand-edited", lmd5: "hand-edited" } : r));
    prod.push({ proname: "reject_pending_job", sig: "uuid, text", md5: "y", nmd5: "y", lmd5: "y" });
    const kinds = Object.fromEntries(diffFunctions(expected, prod, {}).map((d: { key: string; kind: string }) => [d.key, d.kind]));
    expect(kinds).toEqual({
      "enforce_jobs_arrival_integrity()": "unmatched",
      "mark_helper_arrival(uuid,numeric,numeric)": "missing",
      "reject_pending_job(uuid,text)": "present",
    });
  });

  it("a baseline entry accepts only prod's exact body, with a reason", () => {
    const baseline = loadBaseline() as Record<string, { md5: string; reason: string }>;
    for (const [key, entry] of Object.entries(baseline)) {
      expect(entry.reason.length, key).toBeGreaterThan(40);
      expect(entry.md5, key).toMatch(/^[0-9a-f]{32}$/);
    }
    const exp = expected.get("report_helper_no_show(uuid)")!;
    const older = [...exp.history].find((h) => h !== exp.md5)!;
    const prod = perfectProd(expected).map((r) =>
      r.proname === "report_helper_no_show" ? { ...r, md5: "pinned", nmd5: older, lmd5: "older" } : r,
    );
    const accept = { "report_helper_no_show(uuid)": { md5: "pinned", reason: "test" } };
    expect(diffFunctions(expected, prod, accept)).toEqual([]);
    expect(diffFunctions(expected, prod, { "report_helper_no_show(uuid)": { md5: "something-else", reason: "test" } })).toHaveLength(1);
  });
});

/**
 * Issue #1802 (2026-09-25): 20260925143327 rewrote the notification copy of 11
 * functions through pg_get_functiondef + regexp_replace + EXECUTE. Prod applied
 * it exactly as written; the nightly check, which replayed CREATE statements
 * only, called all 11 "unmatched". The detector and the repo-side guards now
 * share one rewrite parser (scripts/lib/functionRewrites.mjs), and these tests
 * hold them to the same answer.
 */
describe("function-body drift — in-place rewrites are replayed", () => {
  const expected = expectedFunctions() as Map<string, Exp>;
  const effective = effectiveDefs(join(process.cwd(), "supabase/migrations"));
  /** The body of a CREATE statement: between `AS $tag$` and the closing tag. */
  const bodyOf = (stmt: string) => {
    const open = /\bAS\s+(\$\w*\$)/i.exec(stmt)!;
    const start = open.index + open[0].length;
    return stmt.slice(start, stmt.indexOf(open[1], start));
  };
  const rewritten = [...effective.entries()].filter(([, d]) => d.rewrites.length > 0);

  it("inventories the rewritten functions (a parser that finds none must not pass)", () => {
    // EXACT (2026-10-27, Train D): 30. 20261027172503 (Declutter hide-fees:
    // notices name no fee) rewrites 14 declutter_* functions in place
    // (apply_seller_fault, close_paid_order, complete_handover,
    // delivery_on_task_event, delivery_raise_paid, delivery_raises_on_task_close,
    // handover_sweep, refund_after_handover, refund_paid_order, report_no_show,
    // report_not_delivered, seller_cancel_delivery, seller_out_fee_notice,
    // setup_job_fee_debt; 20261027174633 rewrites setup_job_fee_debt again).
    // (Earlier 2026-10-27: 16.) 20261027201034 re-created check_referral_bonus
    // (referral pays once both have a job), so its in-place copy rewrite is
    // superseded. (2026-10-25: 17.) 20261025203540 (fee-free notice copy, owner
    // 2026-10-25) rewrites 11 functions in place and 20261025214015 (the SQL
    // fee default is 10) rewrites 2, on top of the 4 below.
    // (2026-10-17: 4.) 20261018024631 re-created
    // notify_helper_on_direct_offer with the rewritten copy ('Someone') in it.
    // (2026-10-03: 5 of 20260925143327's 11.) 20261003214350 (Q1185)
    // re-created respond_to_direct_offer and expire_pending_direct_offers with
    // the new copy written in.
    // (2026-09-27: 7.) 20260925154606 re-created
    // notify_on_job_update and poster_cancel_job with the new copy already in
    // them; 20260927012806 (then 20260927220819, Q402) re-created helper_cancel_booking and 20260927012241
    // re-created sweep_no_show_alerts, both with the new copy written in; the
    // older link rewrites (20260831232514, 20260901021929) were all superseded
    // by later CREATEs.
    // (2026-10-28: 29.) 20261028200440 (audit 3 notices) re-created declutter_delivery_on_task_event, which
    // 20261027172503 had rewritten in place, so it is a plain CREATE again.
    // (2026-10-28: 28.) 20261028210552 (A3-8, the sale notices name the item) re-created
    // declutter_complete_handover, which 20261027172503 had rewritten in place, from its effective body.
    // (2026-10-28: 27.) 20261028223036 (#37, notices open the recipient's tab) re-created
    // declutter_handover_sweep the same way.
    // (2026-10-29: 25.) 20261029224147 (D2-5, the admin's decision closes the refund request) re-created
    // declutter_refund_after_handover, which an earlier migration had rewritten in place, as a plain CREATE.
    // (2026-10-28: 26.) 20261028225038 (the porch DAY) re-created declutter_report_no_show the same way.
    // (2026-10-30: 24.) 20261030002630 (Q2477, a paid order is never cancelled) re-created
    // declutter_seller_cancel_delivery as a refusal, so 20261027172503's in-place notice rewrite is superseded.
    // (2026-10-30: 26.) 20261030220537 (notices say no escrow) rewrites five functions in place; the count rose by two.
    // (2026-10-31: 25.) 20261031013445 (a Helpr who cancelled) re-created helper_cancel_booking as a plain CREATE.
    // (2026-10-31: 24.) 20261031004529 (handover money) re-created a function that had been rewritten in place.
    // (2026-10-31: 23.) 20261031015647 (JOBS-14) re-created poster_cancel_job from its effective body, so
    // 20261030220537's in-place rewrite of it is superseded.
    // (2026-10-31: 22.) 20261031231150 (BUY-36, a Helpr who can't finish) re-created declutter_close_paid_order from
    // its effective body, so 20261027172503's in-place rewrite of it is superseded.
    // (2026-11-02: 21.) 20261102070622 (Q1979, late-cancel notices in whole dollars) re-created
    // settle_one_off_jobs_for_banned_account from its effective body, so the in-place rewrites of 20261025203540 and
    // 20261030220537 are superseded.
    // (2026-11-02: 18.) 20261102043115 (job notices say the next step) re-created notify_on_payment_escrowed and
    // notify_on_application, and 20261102055222 (a moving payout blocks the failed-bank cancel) re-created
    // cancel_job_after_failed_bank_payment, each from its effective body: the copy 20261030220537 (#60-#100) and
    // 20261025203540 (#230) wrote in place is written in ('Payment secured', 'is safely held', 'Not picked this time',
    // 'They went with someone else', 'You haven''t been charged anything.'; read 11-02, builder 164), so those
    // in-place rewrites are superseded.
    // (2026-11-02: 16.) 20261102131745 (Q2675, a block strikes only inside 24 h) re-created block_user_and_settle and
    // 20261102070659 (series release, neutral words) re-created series_release_dates, each from its effective body:
    // all six in-place rewrites of 20261025203540 on block_user_and_settle (#70-#120) and #140 on series_release_dates
    // are written in (each old pattern absent, each replacement present; read 11-02, Builder 4), so they are superseded.
    // (2026-11-03: 15.) 20261103142625 (Q2390 packet 30) re-created bill_helpr_fault_card_fee from its effective body:
    // 20261025203540's in-place rewrites #200/#210 are written in ('Amount owed added', '$%s is added to what you
    // owe'; the old 'Card fee added' / 'card fee is added' absent; read 11-03, Lander 53), so they are superseded.
    // (2026-11-03: 12.) Train 7 (Lander 57) re-created three functions from their effective bodies, so
    // 20261027172503's in-place rewrites of them are superseded (read 11-03, Lander 57: each replacement present,
    // each old pattern absent): 20261103162420 (Q2390 p32) declutter_refund_paid_order (#40/#50, 'Your refund is on
    // its way.' and 'The cost of refunding that payment'); 20261103214533 (Q1938) declutter_setup_job_fee_debt
    // (#180/#190 'Amount owed added', and 20261027174633's #10-#30 Q1937 order cap); 20261103215616 (Q1938 notice)
    // declutter_apply_seller_fault (#210 'Nothing is owed for it'; #200's sentence is deliberately replaced by the
    // paid-for-time / neutral line, lead PASS 11-03).
    // (2026-11-09: 11.) F192 (Builder 6) re-created track_revision_scope_creep from its LIVE body (20261109193417,
    // which already carries 20260925143327's "The person who posted this job" rewrite), so that rewrite is superseded.
    // (2026-12-15: 10.) JOB-408 (20261215233411) re-created helper_abort_job from its LIVE body (pg_get_functiondef read
    // 12-15, which carries 20260925143327's and 20261030220537's rewrites), so both are superseded for it.
    // (2026-12-16: 14.) JOB-458 (20261217110440, refund and Guarantee notices say "our team") rewrites
    // refund_agreements_due, guarantee_escalate, rpc_guarantee_helpr_answer and rpc_guarantee_poster_answer in place
    // (rpc_answer_refund_request already carried 20261025203540's rewrite).
    // (2026-12-17, ftu train on the merged jobs train: 13.) FTU-0334 (20261217120000, audit 12-16 lane ftu-03) re-created
    // notify_helper_application_viewed as a plain CREATE that names the poster, so 20260925143327's in-place rewrite
    // (#30) of it is superseded.
    // (2026-12-22: 14.) SHO-502 (20261221210909, shop specials) rewrites export_my_data in place: it only adds the
    // shop_specials section (the caller's own shop) before shop_item_variants, over 20261217024427's body.
    // (2026-12-22: still 14, same function.) V-324 (20261222070201, saved addresses) adds the member's saved addresses to export_my_data in
    // place, right before its shop_item_variants section.
    // (2026-12-26: 37.) Audit 12-25 rewrites 23 more functions in place (20261226052717 to 20261226052723): notice words
    // with no em dash, the back-out words (respond_to_direct_offer's too), the email list, the payment text kind and the crew payout notice.
    // (2026-12-26: 36.) JOBS-02 (20261226064431) adds one condition to expire_unanswered_offers in place: an "any day this
    // week" job whose other days come back is not "too late to hire someone else".
    // (2026-12-28: 37.) SET-08 (20261228053333) makes the push, the texts and the email ask the same switch: its
    // in-place rewrite of fan_out_push_on_notification is the new one (the other two were on the list already).
    // (2026-12-28: 39.) 20261228144647 makes both saved-search functions match the masked place, in place.
    // (2026-12-28: 40.) HOM-03 (20261228140254) lets a rental emergency pass the push switch and the text rules, in place:
    // the text functions join the list (fan_out_push_on_notification was on it).
    // (2026-12-28: 48.) JWO (20261228101502) rewrites the notices around a job's day in place, eight functions new here.
    // (2026-12-28: 57.) JWO's review (20261228154117, 20261228154153) rewrites nine more in place: one confirm deadline,
    // and the crew's own steps, answer and early pay while one part is reported.
    // (2026-12-28: 58.) JWO-19 (20261228172854): email_queue_rule ends the crew and come-back notices' emails.
    // (2026-12-28: 59.) JWO-23 (20261228175206): rpc_supersede_dispute_decision carries a crew's words to the new case.
    // (2026-12-28: 61.) JWO-23 (20261228154153): owner_alert_text and notify_ops_dispute_filed read a crew report's own words.
    // (2026-12-28: 92.) The parser reads the plain-text rows too (functionRewrites.mjs, TEXT_TUPLE), so 31 functions the
    // Messages and Homes audits patch in place are replayed: 20261228084053, 20261228102835 and 20261228141430 to 141838.
    // Before this the nightly drift check would have called each of them patched by hand.
    // (2026-12-28: 93.) 20261228191408: enforce_dispute_opener_column_whitelist refuses when its flag was never raised.
    // (2026-12-28: 94.) JWO-23 (20261228154153): report_continue_day_missed reads its note for danger.
    // (2026-12-28: 95.) 20261229014615: notify_ops_dispute_answer_safety posts to Slack once in 15 minutes.
    // (2026-12-29: 96.) 20261229035727: shops_mark_ready names the later day from the kept no-show moment.
    // (2026-12-29: 98.) 20261229040221: rpc_report_crew_member_problem and rpc_add_dispute_evidence keep the photos about one
    // crew member beside the words.
    // (2026-12-29: 99.) Q2919 (20261229040948): helper_abort_job reads the reason for leaving for danger.
    // (2026-12-29: 100.) MNO-13 (20261230001504): sweep_jobs_needs_you_reminders names the button Mark fix done.
    // (2026-12-30: 93.) The homes law work (20261230171101, 171103, 171104) re-created seven Homes functions from their effective
    // bodies, so the in-place rewrites of 20261228141830 to 141838 are superseded for them: rentals_end_tenancy,
    // rentals_rent_ledger, rentals_deposit_sweep, rentals_lease_send, _withdraw, _request_changes and _sign.
    // (2026-12-30: 92.) 20261230155754 re-created sweep_backout_notice_reminders with its "Tap Got it" line (rewritten in place by
    // 20261228084053) and quiet nights, so that rewrite is superseded too.
    // (2026-12-30: 93.) 20261230155755: purge_user_data queues what is left on a deleted account's gift cards for its buyer.
    expect(rewritten.length).toBe(93);
    const copy = rewritten.filter(([, d]) => d.rewrites.some((r) => r.startsWith("20260925143327"))).map(([n]) => n);
    expect(copy.sort()).toEqual([]);
  });

  it("a rewrite row with a comment inside stops the check; a commented-out one changes nothing", () => {
    const block = (row: string) => `DO $do$ BEGIN FOR r IN SELECT * FROM (VALUES\n${row}\n) AS t LOOP v := pg_get_functiondef(o); EXECUTE regexp_replace(v, r.pat, r.rep, r.flags); END LOOP; END $do$;`;
    const rewrites = (row: string) => extractFunctionEvents(block(row), "1.sql").filter((e: { kind: string }) => e.kind === "rewrite").map((e: { name: string }) => e.name);
    const row = "(1, 'f', $p$a$p$, $q$b$q$, '')";
    expect(rewrites(row)).toEqual(["f"]);
    expect(rewrites(row.replace("$q$b$q$", "$q$b -- why$q$"))).toEqual(["f"]);
    for (const inside of ["-- why\n", "/* why */ "]) expect(() => rewrites(row.replace("$q$", `${inside}$q$`))).toThrow(/1\.sql: a comment inside rewrite row 1 \(f\) hides it/);
    for (const off of [`-- ${row}`, `/* ${row} */`]) expect(rewrites(off)).toEqual([]);
  });

  // @mutate scripts/lib/functionRewrites.mjs |   stopAtUnreadRows(code, file); |   void [stopAtUnreadRows, file];
  it("a rewrite row in a shape nobody reads stops both readers and is named (2026-12-29)", () => {
    const block = (rows: string, call: string) => `DO $do$ BEGIN FOR r IN SELECT * FROM (VALUES\n${rows}\n) AS t LOOP v := pg_get_functiondef(o); EXECUTE ${call}; END LOOP; END $do$;`;
    const regex = "regexp_replace(v, r.pat, r.rep, r.flags)", text = "replace(v, r.old_text, r.new_text)";
    const good = "(1, 'f', $p$a (2, 'x', b$p$, $q$c$q$, '')";
    const read = (rows: string, call: string) => () => extractFunctionEvents(block(rows, call), "1.sql");
    expect(read(good, regex)).not.toThrow(); // a row's own text may hold what looks like one
    expect(read("(1, 'public.f(uuid)', $a$x$a$, $b$y$b$)", text)).not.toThrow();
    for (const [name, rows, call, says] of [
      ["quoted strings", `${good},\n(2, 'g', 'a', 'b', '')`, regex, "2 (g)"],
      ["other tags", `${good},\n(2, 'g', $x$a$x$, $y$b$y$, '')`, regex, "2 (g)"],
      ["one column more", `${good},\n(2, 'g', $p$a$p$, $q$b$q$, '', true)`, regex, "2 (g)"],
      ["a signature beside regexp_replace", "(3, 'public.g(uuid)', $p$a$p$, $q$b$q$, '')", regex, "3 (public.g(uuid))"],
      ["no number", "('g', $p$a$p$, $q$b$q$)", regex, "(no number) (g)"],
      ["a call by other names", "(4, 'g', $a$x$a$, $b$y$b$)", "replace(v, r.was, r.now)", "4 (g)"],
    ]) {
      expect(read(rows, call), name).toThrow(`1.sql: rewrite row ${says} is in a shape this reader does not know`);
    }
    expect(read("(2, 'g', 'a', 'b')", "format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.g)")).toThrow(/2 \(g\)/);
    expect(() => extractFunctionEvents("SELECT pg_get_functiondef(o); DO $$ BEGIN PERFORM f((2, 'g', 'a')); END $$;")).not.toThrow();
  });

  it("the detector expects the same post-rewrite body the repo-side guards read, for every rewritten function", () => {
    const mismatched: string[] = [];
    for (const [name, def] of rewritten) {
      const overloads = [...expected.values()].filter((e) => e.name === name && e.state === "defined");
      if (!overloads.length) continue; // dropped since
      const want = normalizeBody(bodyOf(def.stmt));
      if (!overloads.some((e) => normalizeBody(e.body) === want)) mismatched.push(name);
    }
    expect(mismatched).toEqual([]);
  });

  // helper_abort_job's newest CREATE (20260924220318) still says "Tell the
  // poster why"; only the in-place rewrite changes it. (helper_cancel_booking
  // was the subject here until 20260927012806 re-created it with the new copy; 20260927220819 restates that text.)
  it("helper_abort_job is expected to carry 20260925143327's copy, not the text its older CREATE wrote", () => {
    const e = expected.get("helper_abort_job(uuid,text)")!;
    expect(e.state).toBe("defined");
    // 20261030220537 rewrote it again (no "escrow"), keeping 20260925143327's copy; JOB-408 (20261215233411) re-creates
    // it from that live body; JOB-417 (20261222200204) restates it with the poster's 24 hours; JOBS-04 (20261226064431) restates its last line.
    // Q2919 (20261229040948) adds the danger check to it in place.
    expect(e.version).toBe("20261229040948");
    expect(e.body).not.toContain("in escrow");
    expect(e.body).toContain("Tell the person who posted it why you can''t finish.");
    expect(e.body).not.toContain("Tell the poster why you can''t finish.");
  });

  it("helper_cancel_booking is expected to carry both its newest CREATE's copy and 20261025203540's rewrite", () => {
    const e = expected.get("helper_cancel_booking(uuid)")!;
    expect(e.state).toBe("defined");
    // Q1378 restated it at 20261006015121; the fee-free copy rewrites it in place.
    // 20261030220537 then rewrites it again (no "escrow"), keeping the fee-free copy.
    // 20261031013445 re-creates it from that body (a Helpr who cancelled reads so).
    // 20261206175918 (Q1-29, JOB-498) restates that body verbatim plus the crew member's own-slot leave rule;
    // 20261222200202 (JOB-417, JOB-505) restates it with the 2-hour crew close and the late back-out.
    // 20261226052717 (audit 12-25) takes the em dash out of its "scheduled start has passed" hint in place.
    expect(e.version).toBe("20261226052717");
    expect(e.body).toContain("The scheduled start has passed. Contact the person who posted it or support.");
    expect(e.body).toContain("If nobody takes it, most of what you paid comes back to your card.");
    expect(e.body).not.toContain("refunded less the card processing fee");
    expect(e.body).toContain("Message the person who posted it or open a dispute.");
    expect(e.body).not.toContain("Message the poster or open a dispute.");
  });

  it("RED when prod never ran the rewrite: the pre-rewrite body reads as stale, not clean", () => {
    const e = expected.get("helper_abort_job(uuid,text)")!;
    const before = [...e.history].find((h) => h !== e.md5)!;
    expect(before).toBeTruthy();
    const prod = perfectProd(expected).map((r) =>
      r.proname === "helper_abort_job" ? { ...r, md5: "live", nmd5: before, lmd5: "before" } : r,
    );
    const drift = diffFunctions(expected, prod, {});
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({ key: "helper_abort_job(uuid,text)", kind: "stale" });
  });
});
