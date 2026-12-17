/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-080 server half: with the picker down to the two choices that
 * differ (ends_at_tap reads as from_day_before), a ready tap before the day before the ready date must be refused on
 * the server too, or a direct call still makes the two differ. Behaviour: src/test/pglite/shopsReadyTapFromDayBefore
 * .pglite.mjs (ALL PASS; NEW_MIGRATION=skip 3 failed; planted "- 2" 3 failed). This pins the trigger and the words.
 *
 * @mutate supabase/migrations/20261216191700_shops_ready_tap_from_day_before.sql |   IF v_ready IS NOT NULL AND public.shop_local_today() < v_ready - 1 THEN |   IF false THEN
 * @mutate supabase/migrations/20261216191700_shops_ready_tap_from_day_before.sql |   BEFORE INSERT OR UPDATE OF ready_at ON public.shop_handovers\n  FOR EACH ROW EXECUTE FUNCTION public.shop_handovers_ready_day_before_guard(); |   BEFORE INSERT ON public.shop_handovers\n  FOR EACH ROW EXECUTE FUNCTION public.shop_handovers_ready_day_before_guard();
 * @mutate src/lib/shops/errors.ts |   ready_too_early: "You can mark an order ready from the day before it's due.", |
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const SQL = readFileSync("supabase/migrations/20261216191700_shops_ready_tap_from_day_before.sql", "utf8").replace(/--[^\n]*/g, "");

describe("SHO-080: the ready tap opens the day before, on the server", () => {
  it("refuses a non-preorder first ready time before the day before, on insert and on update", () => {
    expect(SQL).toContain("WHERE o.id = NEW.order_id AND o.preorder_item_id IS NULL;");
    expect(SQL).toContain("IF v_ready IS NOT NULL AND public.shop_local_today() < v_ready - 1 THEN");
    expect(SQL).toContain("RAISE EXCEPTION 'ready_too_early' USING ERRCODE = '55000'");
    expect(SQL).toMatch(/BEFORE INSERT OR UPDATE OF ready_at ON public\.shop_handovers\s+FOR EACH ROW EXECUTE FUNCTION public\.shop_handovers_ready_day_before_guard\(\);/);
  });
  it("the refusal reads in words, English and Spanish", async () => {
    __resetLangForTests();
    expect(shopsErrorMessage({ message: "ready_too_early" })).toBe("You can mark an order ready from the day before it's due.");
    setLang("es");
    await ensureLangLoaded();
    expect(shopsErrorMessage({ message: "ready_too_early" })).toBe("Puede marcar un pedido como listo desde el día antes de su fecha.");
    __resetLangForTests();
    setLang("en");
  });
});
