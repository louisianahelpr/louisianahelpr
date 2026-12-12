/**
 * DEC-586 (Declutter deep audit 12-03): the admin Declutter queues hid test accounts by is_seed only, while the admin
 * alerts use public.is_test_subject() (is_seed, test_accounts, fixture emails). The NEWEST definitions of
 * declutter_admin_pending_items and declutter_admin_open_problems now filter by is_test_subject unless
 * p_include_test. The SQL runs verbatim in src/test/pglite/dec586AdminQueuesHideTestSubjects.pglite.mjs
 * (ALL PASS applied 3x; 2 FAILED with NEW_MIGRATION=skip).
 *
 * @mutate supabase/migrations/20261212190000_dec586_declutter_admin_queues_hide_test_subjects.sql | OR NOT public.is_test_subject(i.seller_id)) | OR NOT EXISTS (SELECT 1 FROM public.profiles sp WHERE sp.user_id = i.seller_id AND sp.is_seed))
 * @mutate supabase/migrations/20261212190000_dec586_declutter_admin_queues_hide_test_subjects.sql | OR NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id))) | OR NOT o.is_seed)
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const NEWEST = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
const body = (n: string) => {
  const d = NEWEST.get(n);
  expect(d, n).toBeTruthy();
  return blankSqlComments(d!.stmt);
};

describe("DEC-586: the admin Declutter queues hide every test subject", () => {
  it("the review queue filters the seller through is_test_subject, unless Show test accounts", () => {
    const sql = body("declutter_admin_pending_items");
    expect(sql.length).toBeGreaterThan(200);
    expect(sql).toMatch(/COALESCE\(p_include_test, false\) OR NOT public\.is_test_subject\(i\.seller_id\)/);
  });

  it("the problems queue filters both sides through is_test_subject, unless Show test accounts", () => {
    const sql = body("declutter_admin_open_problems");
    expect(sql.length).toBeGreaterThan(200);
    expect(sql).toMatch(/COALESCE\(p_include_test, false\) OR NOT \(o\.is_seed OR public\.is_test_subject\(o\.buyer_id\) OR public\.is_test_subject\(o\.seller_id\)\)/);
  });
});
