// @mutate supabase/migrations/20261220063446_test_held_payouts_never_page.sql |     IF NOT v_test AND to_regclass('public.error_logs') IS NOT NULL THEN |     IF to_regclass('public.error_logs') IS NOT NULL THEN
// @mutate supabase/migrations/20261220063446_test_held_payouts_never_page.sql |       v_test := public.is_test_subject(r.payee); |       v_test := false;
//
// Owner rule (test data never shows to the owner): a payout or refund held for review that is TEST money never
// pages. Prod 2026-12-17..12-20: the Declutter payout proof (scripts/e2e/declutterPayoutProof.mjs, closeAfterFailure)
// held declutter payout f1154a71-9d2f-4e9a-86a1-b93d9d02f815 ($5.00, is_seed order, enrolled test seller) as
// 'payout_proof_failed', and payout_held_check wrote "Payout or refund held for review: decide it on the admin money
// page" into error_logs at 'error' every day. Reads the NEWEST payout_held_check. Behaviour (red on the old body):
// src/test/pglite/testHeldPayoutsNeverPage.pglite.mjs (NEW_MIGRATION=skip goes red, 3 checks).
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const MIG = resolve(__dirname, "../../supabase/migrations");
const def = effectiveDefs(MIG).get("payout_held_check");
const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");

describe("payout_held_check: held TEST money never pages the owner", () => {
  it("reads the newest definition", () => {
    expect(def?.file).toBe("20261220063446_test_held_payouts_never_page.sql");
    expect(body.length).toBeGreaterThan(1000);
  });

  it("every error_logs insert is behind the not-test gate", () => {
    const inserts = body.split("INSERT INTO public.error_logs").length - 1;
    expect(inserts).toBe(1);
    const gate = body.indexOf("IF NOT v_test AND to_regclass('public.error_logs') IS NOT NULL THEN");
    expect(gate).toBeGreaterThan(0);
    expect(body.indexOf("INSERT INTO public.error_logs")).toBeGreaterThan(gate);
  });

  it("test = an is_seed row/order OR a payee is_test_subject names (the admin-alert rule)", () => {
    expect(body).toContain("v_test := r.is_seed;");
    expect(body).toContain("v_test := public.is_test_subject(r.payee);");
    expect(body.indexOf("v_test := public.is_test_subject(r.payee);")).toBeLessThan(body.indexOf("IF NOT v_test AND to_regclass('public.error_logs')"));
  });
});
