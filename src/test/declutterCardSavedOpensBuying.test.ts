/**
 * DEC-483 (dfix-a-1212): the "Card saved" notice opens the Buying tab, never bare '/declutter' (Browse). The newest
 * declutter_save_card is read from the migrations; the real-database proof is
 * src/test/pglite/dec483CardSavedOpensBuying.pglite.mjs (NEW_MIGRATION=skip turns it red).
 *
 * @mutate supabase/migrations/20261212140500_declutter_card_saved_opens_buying.sql | if you turn those on.', '/declutter?tab=buying'); | if you turn those on.', '/declutter');
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");

describe("DEC-483", () => {
  it("the newest declutter_save_card links its Card saved notice to Buying", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    expect(defs.size).toBeGreaterThan(100);
    const save = defs.get("declutter_save_card");
    expect(save?.file).toContain("20261212140500_declutter_card_saved_opens_buying.sql");
    const body = blankSqlComments(save?.stmt ?? "");
    expect(body).toMatch(/declutter_notify\(p_user, 'payment', 'Card saved',[\s\S]*?, '\/declutter\?tab=buying'\);/);
    expect(body).not.toMatch(/, '\/declutter'\);/);
  });
});
