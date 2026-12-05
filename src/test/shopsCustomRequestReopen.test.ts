/**
 * S2-020 (Shops audit 2, the rest): a request that became an order reopens when that order closes uncharged (the shop
 * declines, its 24 hours run out, the buyer cancels before the accept): 'quoted' while its price is good, 'expired'
 * after. A charged order never reopens it. Behaviour: src/test/pglite/shopsCustomRequestReopen.pglite.mjs (3x;
 * NEW_MIGRATION=skip RED; 5 planted defects RED). S2-021: the shop's notice names the answer-by day (same file).
 * @mutate supabase/migrations/20261204071812_shops_custom_request_name_and_reopened.sql | IF OLD.status = 'held' AND NEW.status IN ('declined', 'expired', 'cancelled') THEN | IF OLD.status = 'held' AND NEW.status IN ('declined', 'expired', 'cancelled', 'completed') THEN
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { newestFunction } from "./helpers/parityReaders";

// The newest migration that creates the reopen trigger (20261112224850 today), found by content: the request sender
// it also defined was restated later (SHO-153/SHO-322, 20261203154755), so S2-021 reads that function's newest copy.
const SQL = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()
  .map((f) => readFileSync(`supabase/migrations/${f}`, "utf8"))
  .filter((sql) => sql.includes("CREATE TRIGGER trg_shop_orders_custom_request_reopen")).pop() ?? "";
const SENDER = newestFunction("shops_send_custom_request").body;

describe("S2-020 a request reopens when its held order closes uncharged", () => {
  it("only an order leaving 'held' for an uncharged close, only its own accepted request", () => {
    expect(SQL).toContain("IF OLD.status = 'held' AND NEW.status IN ('declined', 'expired', 'cancelled') THEN");
    expect(SQL).toMatch(/WHERE cr\.order_id = NEW\.id\s+AND cr\.status = 'accepted'\s+RETURNING/);
    // Past its 7 days the buyer hears the price ended (as the request sweep says it), never across a block.
    expect(SQL).toContain("CONTINUE WHEN v_owner IS NULL OR public.are_users_blocked(r.buyer_id, v_owner);");
    expect(SQL).toContain("SET status = CASE WHEN cr.expires_at > now() THEN 'quoted' ELSE 'expired' END,");
    expect(SQL).toContain("CREATE TRIGGER trg_shop_orders_custom_request_reopen AFTER UPDATE OF status ON public.shop_orders");
    expect(SQL).toContain("REVOKE ALL ON FUNCTION public.shop_orders_custom_request_reopen() FROM PUBLIC, anon, authenticated;");
  });
});

describe("S2-021 the shop's new-request notice names the day to answer by", () => {
  it("7 days out, or the wanted date when sooner", () => {
    expect(SENDER).toContain("Send a price or decline it by %s.");
    expect(SENDER).toContain("to_char(LEAST(p_wanted_date, v_today + 7), 'FMMonth FMDD')");
  });
});
