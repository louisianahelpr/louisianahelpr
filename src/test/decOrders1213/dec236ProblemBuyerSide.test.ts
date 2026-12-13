/**
 * DEC-236 (Declutter deep audit 12-03): on a problem a Helpr or the system reported, the buyer and the seller both wrote
 * the one other_side_* slot, so the second erased the first and each read the other's words as "Your side". The buyer's
 * side of such a problem now has its own columns (buyer_side_*), the read returns each party's own side, the admin queue
 * returns both, a deleted buyer's words are scrubbed, and a Helpr reporter's notice opens Deliver (20261213072439).
 * Executed verbatim 3x in src/test/pglite/dec236ProblemBuyerSide.pglite.mjs (ALL PASS; 5 FAILED with NEW_MIGRATION=skip,
 * which loads the previous newest definitions). The admin card's labels: DeclutterProblemsCard.test.tsx (DEC-236).
 *
 * @mutate supabase/migrations/20261213072439_dec236_declutter_problem_buyer_side.sql |   IF p.reporter_side IN ('helpr', 'system') AND v_side = 'buyer' THEN |   IF false THEN
 * @mutate supabase/migrations/20261213072439_dec236_declutter_problem_buyer_side.sql |     CASE WHEN p.reporter_side = 'helpr' THEN '/declutter?tab=deliver' |     CASE WHEN false THEN '/declutter?tab=deliver'
 * @mutate supabase/migrations/20261213072439_dec236_declutter_problem_buyer_side.sql |    WHERE p.order_id = o.id AND o.buyer_id = p_user_id\n     AND (p.buyer_side_note IS NOT NULL | WHERE false\n     AND (p.buyer_side_note IS NOT NULL
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const FILE = "20261213072439_dec236_declutter_problem_buyer_side.sql";
const NEWEST = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
const body = (n: string) => {
  const d = NEWEST.get(n);
  expect(d, n).toBeTruthy();
  return blankSqlComments(d!.stmt);
};

describe("DEC-236: a Helpr- or system-reported problem keeps the buyer's and the seller's side apart", () => {
  it("add_side writes the buyer's side to buyer_side_* on a Helpr/system problem, else other_side_*", () => {
    const sql = body("declutter_problem_add_side");
    expect(sql.length).toBeGreaterThan(1000);
    const branch = sql.indexOf("IF p.reporter_side IN ('helpr', 'system') AND v_side = 'buyer' THEN");
    expect(branch).toBeGreaterThan(0);
    const buyerSet = sql.indexOf("SET buyer_side_note = btrim(p_note)", branch);
    const otherSet = sql.indexOf("SET other_side_note = btrim(p_note)", branch);
    expect(buyerSet).toBeGreaterThan(branch);
    expect(otherSet).toBeGreaterThan(buyerSet);
    expect(sql).toContain("CASE WHEN p.reporter_side = 'helpr' THEN '/declutter?tab=deliver'");
  });

  it("the order's problem read returns the buyer their own side on a Helpr/system problem", () => {
    const sql = body("declutter_order_problem");
    expect(sql).toMatch(/'other_side_note', CASE WHEN p\.reporter_side IN \('helpr', 'system'\) AND o\.buyer_id IS NOT DISTINCT FROM v_uid\s+THEN p\.buyer_side_note ELSE p\.other_side_note END/);
  });

  it("the admin queue returns the buyer's side, and the member scrub clears it", () => {
    // DEC-604 (20261213073124) appends case_facts and talk after these two; the buyer's side stays in the list.
    expect(body("declutter_admin_open_problems")).toMatch(/buyer_side_note text, buyer_side_photo_paths text\[\][,)]/);
    expect(body("declutter_admin_open_problems")).toContain("p.buyer_side_note, p.buyer_side_photo_paths");
    const scrub = body("declutter_scrub_member");
    expect(scrub).toContain("SET buyer_side_note = NULL, buyer_side_photo_paths = '{}'");
    expect(scrub).toContain("AND (p.reporter_side NOT IN ('helpr', 'system') OR o.seller_id = p_user_id)");
    for (const n of ["declutter_problem_add_side", "declutter_order_problem", "declutter_scrub_member"]) {
      expect(NEWEST.get(n)?.file, n).toBe(FILE);
    }
  });
});
