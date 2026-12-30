/**
 * JOB-509 (deep audit 12-03): neither a crew nor a repeating job had ever been followed from hire to payout. The proof is
 * src/test/pglite/crewAndSeriesMoneyPath.pglite.mjs, run by hand (vitest has no database): every migration replayed, the
 * real edge functions run on it, a pretend Stripe. 2026-12-30: 135 pass, and each refusal pinned below was taken out in
 * turn and turned it red. (Three are held twice, so one alone stays green: an ended series, a $300 visit, a second payout.)
 *
 * This guard keeps that proof honest without a database:
 *  1. a new step on a crew or a repeating job joins the proof, or says which proof has it;
 *  2. the refusals the proof was shown red on are still in the live definitions and functions.
 *
 * @mutate src/test/pglite/crewAndSeriesMoneyPath.pglite.mjs | "SELECT public.give_up_series_dates($1, $2::date[]) AS r" | "SELECT 1"
 * @mutate src/test/pglite/crewAndSeriesMoneyPath.pglite.mjs | edge.call("charge-recurring-visits") | Promise.resolve()
 * @mutate supabase/migrations/20261101044659_crew_member_paid_on_approval.sql | AND g.poster_confirmed_completion_at + public.crew_member_payout_delay() <= now() | AND true
 * @mutate supabase/migrations/20260927012806_recurring_split_days.sql | IF TG_OP = 'INSERT' AND v_ended IS NOT NULL THEN | IF false THEN
 * @mutate supabase/functions/charge-recurring-visits/index.ts | helper_id: holderId,\n            status: "accepted", | helper_id: parent.recurring_helper_id,\n            status: "accepted",
 * @mutate supabase/functions/stripe-webhook/handlers/settleRecurringVisitCheckout.ts | else if (session.amount_total !== row.amount_cents) { | else if (false) {
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const read = (p: string) => readFileSync(p, "utf8");
const proof = blankComments(read("src/test/pglite/crewAndSeriesMoneyPath.pglite.mjs"));
const defs = effectiveDefs("supabase/migrations");
const flat = (s: string) => s.replace(/\s+/g, " ");
const sql = (fn: string) => flat(blankSqlComments(defs.get(fn)?.stmt ?? ""));
const edge = (p: string) => flat(blankComments(read(`supabase/functions/${p}`)));

/** Member-called steps on a crew or a series that this walk does not take, and the proof that does. */
const PROVED_ELSEWHERE: Record<string, string> = {
  rpc_report_crew_member_problem: "crewClaimedArrivalReport",
  rpc_poster_remove_crew_member: "posterRemoveCrewMember",
  rpc_group_member_set_proof: "groupRosterLifecycle",
  series_offer_candidates: "seriesOfferCandidates",
};

describe("the crew and repeating-job money proof covers every step", () => {
  const calledByMembers = [...defs.keys()].filter((fn) =>
    /^(rpc_group_member_|rpc_poster_\w*member|rpc_report_crew_|accept_group_application$|(claim|give_up|offer)_series_|series_offer_|end_recurring_series$)/.test(fn)
    && !/RETURNS trigger/i.test(sql(fn)));

  it("a step a member can take is walked here, or named with its own proof", () => {
    expect(calledByMembers.length).toBeGreaterThan(12);
    const missing = calledByMembers.filter((fn) => !proof.includes(`public.${fn}(`) && !(fn in PROVED_ELSEWHERE));
    expect(missing).toEqual([]);
  });

  it("each proof named instead really calls that step, and none is named for nothing", () => {
    for (const [fn, file] of Object.entries(PROVED_ELSEWHERE)) {
      expect(calledByMembers, fn).toContain(fn);
      expect(proof.includes(`public.${fn}(`), `${fn} is walked here now: drop it from the list`).toBe(false);
      expect(blankComments(read(`src/test/pglite/${file}.pglite.mjs`)), `${file} calls ${fn}`).toContain(fn);
    }
  });

  it("the money moves through the real functions, never a copy of their writes", () => {
    for (const fn of ["process-scheduled-payouts", "create-payment", "charge-recurring-visits"]) expect(proof).toContain(`edge.call("${fn}"`);
    expect(proof).toContain('edge.load("stripe-webhook/handlers/settleRecurringVisitCheckout.ts")');
    expect(proof).not.toMatch(/INSERT INTO public\.(payout_transfers|payment_refunds)[^;]*'paid'/);
  });

  it("it tries what must be refused, on both kinds of job", () => {
    const at = proof.indexOf("== REPEATING");
    const tries = (part: string) => (part.match(/await refused\(/g) ?? []).length;
    expect(at).toBeGreaterThan(0);
    expect(tries(proof.slice(0, at))).toBeGreaterThan(14);
    expect(tries(proof.slice(at))).toBeGreaterThan(9);
  });
});

describe("the refusals the proof went red on still stand", () => {
  it.each<[string, string]>([
    ["enforce_group_roster_award_gate", "IF NOT public.job_payment_is_listed(v_payment) THEN"],
    ["enforce_group_member_completion_gates", "IF NEW.poster_confirmed_arrival_at IS NULL AND NEW.helper_arrival_verified_at IS NULL THEN"],
    ["crew_members_due_early_payout", "AND g.poster_confirmed_completion_at + public.crew_member_payout_delay() <= now()"],
    ["enforce_series_visit_within_end", "IF TG_OP = 'INSERT' AND v_ended IS NOT NULL THEN"],
    ["give_up_series_dates", "AND NOT EXISTS (SELECT 1 FROM public.jobs c WHERE c.parent_job_id = v_job.id AND c.date_needed = h.visit_date FOR SHARE)"],
  ])("%s", (fn, line) => expect(sql(fn)).toContain(line));

  it("a visit is booked for whoever holds the date, and a wrong payment is never taken for the bill", () => {
    expect(edge("charge-recurring-visits/index.ts")).toContain('helper_id: holderId, status: "accepted", helper_confirmed_at:');
    expect(edge("stripe-webhook/handlers/settleRecurringVisitCheckout.ts")).toContain("else if (session.amount_total !== row.amount_cents) {");
  });
});
