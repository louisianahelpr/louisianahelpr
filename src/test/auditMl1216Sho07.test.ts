/**
 * Audit fix lane sho-07 (Shops deep audit 12-03, re-run 12-16). One describe per finding id.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const code = (p: string) => readFileSync(p, "utf8");

describe("SHO-479: account deletion refusals for Shops give the way out", () => {
  it("a shop owed a payout is told where to fix payouts or to contact support, in English and Spanish", () => {
    const purge = code("supabase/functions/_shared/accountPurge.ts");
    expect(purge).toMatch(/SHOP_PAYOUT_BLOCKS_DELETION_MESSAGE =\s*"[^"]*Set up or fix payouts in Settings[^"]*contact support/);
    expect((en as Record<string, string>)["deleteRefusal.shopPayout"]).toMatch(/Set up or fix payouts in Settings/);
    expect((es as Record<string, string>)["deleteRefusal.shopPayout"]).toMatch(/Configure o arregle los pagos en Ajustes/);
  });

  it("a fee debt names a Shops order too (declutter_seller_fee_debts.shop_refund_id)", () => {
    expect(code("supabase/functions/_shared/accountPurge.ts")).toMatch(/FEE_DEBT_BLOCKS_DELETION_MESSAGE =\s*"[^"]*Shops order/);
    expect((en as Record<string, string>)["deleteRefusal.feeOwed"]).toMatch(/Shops order/);
    expect((es as Record<string, string>)["deleteRefusal.feeOwed"]).toMatch(/pedido de Shops/);
  });

  it("the admin refusal names the order or payout and no longer mentions a payment page (closed before the check)", () => {
    const admin = code("supabase/functions/admin-delete-user/index.ts");
    expect(admin).not.toMatch(/a payment page open/);
    expect(admin).toMatch(/Shops order in progress[^`]*\$\{active\.detail/);
    expect(admin).toMatch(/still owed a payout for an order \(\$\{active\.detail/);
  });
});

describe("SHO-497: following a shop says it turns on alerts", () => {
  it("Follow shows an actionable toast (passes toastPolicy) that opens the Shops notification settings", () => {
    const view = code("src/components/shops/ShopView.tsx");
    expect(view).toMatch(/toast\.success\(t\("shv\.followToast"[\s\S]{0,200}action: \{ label: t\("shv\.followSettings"\), onClick: \(\) => navigate\("\/profile\?tab=notifications&show=shops"\)/);
    const E = en as Record<string, string>;
    const S = es as Record<string, string>;
    expect(E["shv.followToast"]).toBe("Following. We'll tell you when {name} adds something new, at most once a day.");
    expect(S["shv.followToast"]).toContain("{name}");
    expect(S["shv.followSettings"]).toBe("Ajustes");
    expect(`${E["shv.followToast"]}${S["shv.followToast"]}`).not.toMatch(/—/);
  });
});

describe("SHO-492: a shop's order notices retire once the shop answers", () => {
  // Backend proof: src/test/pglite/shopsOrderNoticesRetire.pglite.mjs (NEW_MIGRATION=skip is red).
  const DEFS = effectiveDefs("supabase/migrations");
  const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
  it("'New order' and the sweep's shop reminders carry the order as their ref", () => {
    const held = flat(DEFS.get("shop_mark_order_held")?.stmt ?? "");
    expect(held).toContain("PERFORM public.declutter_notice_ref(o.id); PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'New order',");
    const sweep = flat(DEFS.get("sweep_needs_you_reminders")?.stmt ?? "");
    expect(sweep).not.toContain("IF r.step <> 'shop_order' THEN");
    expect(sweep).toContain("PERFORM public.declutter_notice_ref(CASE WHEN r.step = 'no_show_answer' THEN r.order_id ELSE r.ref_id END);");
  });
  it("an order leaving 'held' runs declutter_retire_ref_notices", () => {
    const mig = flat(code("supabase/migrations/20261217023052_shops_order_notices_retire.sql"));
    expect(mig).toContain("CREATE TRIGGER trg_shop_orders_retire_notices AFTER UPDATE OF status ON public.shop_orders FOR EACH ROW WHEN (OLD.status = 'held' AND NEW.status IS DISTINCT FROM 'held') EXECUTE FUNCTION public.declutter_retire_ref_notices();");
  });
});

describe("SHO-493: Shops receipts are emailed by title, and a strike is not a receipt", () => {
  // Backend proof: src/test/pglite/shopsDownloadReceiptEmail.pglite.mjs (SHO493=skip is red).
  it("the newest trigger mails 'Order paid in full' and 'New preorder', and never the no-show strike notices", () => {
    const sql = code("supabase/migrations/20261217024500_shops_order_emails_receipts_by_title.sql").replace(/\s+/g, " ");
    expect(sql).toContain("NEW.title IN ('New order', 'New preorder', 'Payment sent') AND NEW.link LIKE '/shops/dashboard%'");
    expect(sql).toMatch(/NEW\.title IN \([^)]*'Order paid in full'\) AND NEW\.link LIKE '\/shops\/orders%'/);
    expect(sql).toContain("NEW.title NOT IN ('Missed pickup', 'Missed delivery', 'Missed appointment')");
    // Those are still the titles the newest functions send.
    const DEFS = effectiveDefs("supabase/migrations");
    expect(DEFS.get("shop_balance_paid")?.stmt).toContain("'Order paid in full'");
    expect(DEFS.get("shop_mark_order_held")?.stmt).toContain("'New preorder'");
    expect(DEFS.get("shops_report_no_show")?.stmt).toContain("'Missed pickup'");
  });
});
