/**
 * Shops deep audit 12-03, lane ml-sho-04 (12-16), migration 20261217014349: the cancel and refund notices' words, who
 * is told, and which shop notices are emailed. Read from the effective (newest) definitions, so a later restatement
 * that drops a fix turns this red.
 *
 * @mutate supabase/migrations/20261228134635_shops_ready_day_reminders.sql | 'Order cancelled late', 'No-show recorded', | 'No-show recorded',
 * @mutate supabase/migrations/20261222200304_sho301_part_refunds.sql |   IF v_outcome IN ('closed_refunded', 'closed_partially_refunded') THEN | IF false THEN
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const DIR = join(process.cwd(), "supabase/migrations");
const DEFS = effectiveDefs(DIR);
const body = (fn: string) => blankSqlComments(DEFS.get(fn)?.stmt ?? "");
// The newest migration that creates the email trigger (comments blanked, so only a real CREATE counts).
const MIG = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()
  .map((f) => blankSqlComments(readFileSync(join(DIR, f), "utf8")))
  .filter((sql) => sql.includes("CREATE TRIGGER trg_email_shop_order_notice")).slice(-1)[0] ?? "";

describe("SHO-311 (reverted in the landing train): the ban refusal stays on a buyer's cancel", () => {
  it("shops_buyer_cancel_order keeps its ban refusal and still checks the order is the caller's", () => {
    const b = body("shops_buyer_cancel_order");
    expect(b).toMatch(/IF public\.is_caller_banned\(\) THEN\s+RAISE EXCEPTION 'account_restricted'/);
    expect(b).toMatch(/o\.buyer_id IS DISTINCT FROM v_uid/);
  });
});

describe("SHO-314 SHO-318 SHO-309: the cancel notices' words", () => {
  const b = body("shops_buyer_cancel_order");
  it("the buyer's free-cancel notice names one small card processing cost and no sales tax", () => {
    expect(b).toContain("A small card processing cost isn''t refunded. Card refunds usually show up in 5 to 10 business days.");
    expect(b).not.toMatch(/sales tax on it/);
  });
  it("the shop is told the items went back into stock, or that it needn't hand a late-cancelled order over", () => {
    expect(b).toContain("Don''t make it; the items went back into your stock.");
    expect(b).toContain("You don''t need to hand it over.");
  });
  it("a late cancel with a delivery refund says so and returns delivery_refund_cents", () => {
    expect(b).toMatch(/FROM public\.shop_delivery_refunds d WHERE d\.order_id = o\.id/);
    expect(b).toContain("Your delivery money is coming back separately.");
    expect(b).toMatch(/'delivery_refund_cents', v_delivery/);
  });
});

describe("SHO-315: one strike wording", () => {
  it("the strike notice says paused, what stops, and that each strike ends a year after it's given", () => {
    const b = body("shop_give_strike");
    expect(b).not.toMatch(/closes for you|is closed for you/);
    // (train) SHO-433 (fix/audit-ml-1216-sho-06) took one wording for every strike line: "can't order or sell in Shops".
    expect(b).toContain("At 3 strikes you can''t order or sell in Shops until one ends.");
    expect(b).toContain("so you can''t order or sell in Shops until you are back under 3");
    expect(b).toContain("Each strike ends a year after it was given.");
  });
});

describe("SHO-310: a refund made by hand in Stripe tells the buyer", () => {
  it("shop_record_hand_refund notifies the buyer on a closed refund, linking My orders", () => {
    const b = body("shop_record_hand_refund");
    const at = b.indexOf("IF v_outcome IN ('closed_refunded', 'closed_partially_refunded') THEN");
    expect(at).toBeGreaterThan(0);
    const tail = b.slice(at, at + 600);
    expect(tail).toMatch(/declutter_notify\(o\.buyer_id, 'payment', 'Order refunded'/);
    expect(tail).toContain("'/shops/orders?order=' || o.id::text");
  });
});

describe("SHO-306: the shop's cancel and refund notices are emailed", () => {
  it("the newest trg_email_shop_order_notice lists the shop's titles on /shops/dashboard", () => {
    const last = MIG.slice(MIG.lastIndexOf("CREATE TRIGGER trg_email_shop_order_notice"));
    for (const title of ["Order cancelled", "Order cancelled late", "No-show recorded", "Order refunded", "Preorder cancelled"]) {
      expect(last, title).toMatch(new RegExp(`NEW\\.title IN \\([^)]*'${title}'[^)]*\\)\\s+AND NEW\\.link LIKE '/shops/dashboard%'`));
    }
    // (train) Only later restatements that keep these titles: SHO-493's receipts-by-title (20261217024500).
    const later = readdirLater("trg_email_shop_order_notice");
    expect(later).toEqual([
      "20261217024500_shops_order_emails_receipts_by_title.sql",
      "20261222200308_sho284_shop_order_deadline_emails.sql", // SHO-284: two title lists added, these kept
      "20261228134635_shops_ready_day_reminders.sql", // SMA-17/SMA-19: two title lists added, these kept
    ]);
  });
});

function readdirLater(name: string): string[] {
  return readdirSync(DIR)
    .filter((f) => f > "20261217014349_shops_cancel_refund_words_and_emails.sql" && f.endsWith(".sql"))
    .filter((f) => readFileSync(join(DIR, f), "utf8").includes(`CREATE TRIGGER ${name}`));
}

describe("SHO-326 SHO-335: custom request and price endings (20261217022201)", () => {
  it("a price already ordered says so, before the not-open refusal", () => {
    const b = body("shops_order_custom_quote");
    const already = b.indexOf("IF r.status = 'accepted' THEN");
    expect(already).toBeGreaterThan(0);
    expect(b.slice(already, already + 200)).toMatch(/RAISE EXCEPTION 'quote_already_ordered'/);
    expect(already).toBeLessThan(b.indexOf("RAISE EXCEPTION 'quote_not_open'"));
  });
  it("the sweep tells the shop its price ended, and never ends a price whose page is still open", () => {
    const b = body("shop_custom_request_sweep");
    expect(b).toContain("'Your price for a custom request ended without an order. There is nothing to do.'");
    expect(b).toMatch(/o\.status = 'awaiting_hold'\s+AND o\.created_at > now\(\) - interval '31 minutes'/);
  });
  it("switching custom orders off closes open requests, supersedes their pages and tells each buyer", () => {
    const b = body("shops_set_custom_orders");
    expect(b).toMatch(/IF p_mode = 'off' THEN/);
    expect(b).toMatch(/SET status = 'declined'[\s\S]*c\.status IN \('requested', 'quoted'\)/);
    expect(b).toMatch(/SET status = 'superseded'/);
    expect(b).toContain("stopped taking custom orders, so your request closed. Nothing was charged.");
    expect(b).toMatch(/CONTINUE WHEN public\.are_users_blocked\(r\.buyer_id, v_uid\)/);
  });
});

describe("SHO-330: a shop can change an open price (20261217023142)", () => {
  const b = body("shops_quote_custom_request");
  it("an open, unexpired price can be sent again; anything else is still refused", () => {
    expect(b).toMatch(/v_requote := r\.status = 'quoted' AND r\.expires_at > now\(\);/);
    expect(b).toMatch(/IF r\.status <> 'requested' AND NOT v_requote THEN\s+RAISE EXCEPTION 'request_not_open'/);
  });
  it("the old price's unpaid page is superseded, order_id cleared, and the buyer told it changed", () => {
    expect(b).toMatch(/IF v_requote THEN\s+UPDATE public\.shop_orders o SET status = 'superseded'/);
    expect(b).toMatch(/SET status = 'quoted', order_id = NULL,/);
    // (train) SHO-348 (fix/audit-ml-1216-sho-05): both prices say the day and time to order by.
    expect(b).toContain("'%s changed the price to %s for your custom order%s. Order it by %s in Shops > Orders.'");
  });
  it("the owner-only and eligibility checks still come first", () => {
    expect(b.indexOf("shops_assert_owner_eligible()")).toBeLessThan(b.indexOf("v_requote :="));
    expect(b).toMatch(/s\.owner_id IS DISTINCT FROM v_uid/);
  });
});
