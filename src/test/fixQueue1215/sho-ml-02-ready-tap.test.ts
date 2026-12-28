/**
 * SHO-273 (owner, 2026-12-22): "Mark ready" shows once an order is accepted and tells both sides what it does to the
 * buyer's free cancel. It replaces SHO-080's day-before gate (20261216191700), whose trigger is dropped. Behaviour:
 * src/test/pglite/shopsMoneyRules.pglite.mjs, section SHO-273. This pins the drop, the notice and the shop's own line.
 *
 * @mutate supabase/migrations/20261222200303_sho273_ready_tap_once_accepted.sql | DROP TRIGGER IF EXISTS trg_shop_handovers_ready_day_before_guard ON public.shop_handovers; |
 * @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql |     END \|\| v_cancel, |     END,
 * @mutate src/lib/shops/readyTap.ts |   if (after > nowMs) return | if (false) return
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { readyTapLine } from "@/lib/shops/readyTap";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "../helpers/effectiveFunctionDefs";

const DIR = "supabase/migrations";
/** Every migration in order: what one drops, a later one could make again. */
const ALL = migrationFiles(DIR).map((f) => blankSqlComments(readFileSync(`${DIR}/${f}`, "utf8"))).join("\n");
const READY = blankSqlComments(effectiveDefs(DIR).get("shops_mark_ready")?.stmt ?? "");
const NOW = Date.parse("2026-06-01T18:00:00Z");
const order = (over: Partial<Parameters<typeof readyTapLine>[0]>) => ({
  cancel_policy: "until_handover" as const, ready_date: "2026-06-10", ready_tap_cancel: "from_day_before" as const, preorder_item_id: null, ...over,
});

describe("SHO-273: the ready tap opens once the order is accepted", () => {
  it("the server drops the day-before gate and the ready notice says what happened to the free cancel", () => {
    const made = ALL.lastIndexOf("CREATE TRIGGER trg_shop_handovers_ready_day_before_guard");
    expect(made).toBeGreaterThan(0);
    expect(ALL.lastIndexOf("DROP TRIGGER IF EXISTS trg_shop_handovers_ready_day_before_guard ON public.shop_handovers;")).toBeGreaterThan(made);
    expect(READY).toContain("END || v_cancel,");
  });
  it("the shop reads what the tap does before tapping, by the order's own cancel rule", () => {
    expect(readyTapLine(order({ ready_tap_cancel: "ends_at_tap" }), NOW)).toBe("Tells the buyer it's ready. After this they can't cancel for a refund.");
    expect(readyTapLine(order({}), NOW)).toMatch(/^Tells the buyer it's ready\. They can still cancel for a refund until the end of Mon, Jun 8\.$/);
    expect(readyTapLine(order({ cancel_policy: "until_accept" }), NOW)).toBe("Tells the buyer it's ready.");
    expect(readyTapLine(order({ preorder_item_id: "p1" }), NOW)).toBe("Tells the buyer it's ready. After this they can't cancel for a refund.");
  });
  it("an older server's refusal still reads in words, English and Spanish", async () => {
    __resetLangForTests();
    expect(shopsErrorMessage({ message: "ready_too_early" })).toBe("You can mark an order ready from the day before it's due.");
    setLang("es");
    await ensureLangLoaded();
    expect(shopsErrorMessage({ message: "ready_too_early" })).toBe("Puede marcar un pedido como listo desde el día antes de su fecha.");
    __resetLangForTests();
    setLang("en");
  });
});
