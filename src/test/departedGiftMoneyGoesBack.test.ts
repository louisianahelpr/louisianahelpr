/**
 * Owner 2026-12-30 (question 1): money left on a deleted account's gift cards goes back to whoever bought them. The money
 * path is proven by src/test/pglite/departedGiftMoneyGoesBack.pglite.mjs (9 plants each red) and
 * src/test/edge/departedGiftRefunds.test.ts. This holds the wiring neither can see: every way an account ends goes through
 * purge_user_data, which queues the money, and the words a member reads say where it goes.
 *
 * @mutate supabase/migrations/20261230155755_departed_gift_money_goes_back.sql |   PERFORM public.queue_departed_gift_refunds(p_user_id);\n |
 * @mutate supabase/migrations/20261230155755_departed_gift_money_goes_back.sql | REVOKE ALL ON FUNCTION public.claim_departed_gift_refunds(integer) FROM PUBLIC, anon, authenticated; |
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | Money left on your gift cards goes back to whoever bought them, so use it first if you want to spend it. | Use any gift card money first: it goes away with your account.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const sql = blankSqlComments(readFileSync("supabase/migrations/20261230155755_departed_gift_money_goes_back.sql", "utf8"));
const code = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("a deleted account's gift card money goes back to its buyer", () => {
  it("purge_user_data queues it, and all three ways to delete an account run that purge", () => {
    expect(sql).toMatch(/\(1, 'purge_user_data', [\s\S]*?\$q\$\s+PERFORM public\.queue_departed_gift_refunds\(p_user_id\);/);
    const purge = code("supabase/functions/_shared/accountPurge.ts");
    expect(purge).toContain('"purge_user_data"');
    for (const f of ["delete-own-account/index.ts", "admin-delete-user/index.ts", "_shared/under13.ts"]) {
      expect(code("supabase/functions/" + f), f).toMatch(/await purgeAccount\(/);
    }
  });

  it("no member can run any of it or read the table", () => {
    for (const f of ["queue_departed_gift_refunds(uuid)", "claim_departed_gift_refunds(integer)", "finish_departed_gift_refund(uuid, text, text, text)"]) {
      expect(sql, f).toContain("REVOKE ALL ON FUNCTION public." + f + " FROM PUBLIC, anon, authenticated;");
      expect(sql, f).toContain("GRANT EXECUTE ON FUNCTION public." + f + " TO service_role;");
    }
    expect(sql).toContain("ALTER TABLE public.departed_gift_refunds ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("REVOKE ALL ON public.departed_gift_refunds FROM PUBLIC, anon, authenticated;");
    expect(sql).not.toMatch(/CREATE POLICY/);
  });

  it("the Help Center says it, and says nowhere that the money is lost", () => {
    const help = readFileSync("src/pages/info/helpCenter/helpCenterContent.ts", "utf8");
    expect(help).toContain("Money left on your gift cards goes back to whoever bought them, so use it first if you want to spend it.");
    expect(help).not.toMatch(/gift card money first: it goes away/);
  });
});
