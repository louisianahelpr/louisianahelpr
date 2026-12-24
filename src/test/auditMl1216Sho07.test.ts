/**
 * Audit fix lane sho-07 (Shops deep audit 12-03, re-run 12-16). One describe per finding id.
 *
 * @mutate src/components/shops/ShopView.tsx | toast.success(t("shv.followToast", { name: shop.data.name }), { | toast.success(t("shv.followed"), {
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { newestTriggerText } from "./helpers/migrationTriggers";
import { blankSqlComments } from "./helpers/blankNonCode";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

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
    const trg = flat(newestTriggerText("supabase/migrations", "trg_shop_orders_retire_notices"));
    expect(trg).toContain("AFTER UPDATE OF status ON public.shop_orders FOR EACH ROW WHEN (OLD.status = 'held' AND NEW.status IS DISTINCT FROM 'held') EXECUTE FUNCTION public.declutter_retire_ref_notices()");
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
    expect(DEFS.get("shop_settle_no_show")?.stmt).toContain("'Missed pickup'");
  });
});

describe("SHO-480: the Shops notices still in English read in Spanish", () => {
  it("the shop's order reminders, the buyer's no-show notices and the follow alert", () => {
    for (const t of ["Answer the new order", "Order drops soon", "Missed pickup", "Missed delivery", "Missed appointment",
      "New from a shop you follow", "New from Mimi's Kitchen", "Mimi's Kitchen added new items.",
      "A new order at Mimi's Kitchen is waiting on you. Next: accept or decline it by 3:40 PM today, or it drops and the buyer's hold is released.",
      "A new order at Mimi's Kitchen is waiting on you. Next: accept or decline it by 9:00 AM tomorrow, or it drops and the buyer's hold is released.",
      "The shop says you did not pick up your order for December 12. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. You didn't answer in 48 hours, so it is final. If you did pick it up, contact Louisiana Helpr support.",
      "The shop says you weren't there for the delivery of your order for December 12. A missed delivery counts as a late cancel: nothing is refunded and the shop is paid. You didn't answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support.",
      "The shop says you weren't there for your order on December 12. A missed appointment counts as a late cancel: nothing is refunded and the shop is paid. You didn't answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support."]) {
      const es = noticeInSpanish(t);
      expect(es, t).not.toBe(t);
      expect(es, t).not.toMatch(/—/);
    }
    expect(noticeInSpanish("New from Mimi's Kitchen")).toBe("Novedad de Mimi's Kitchen");
    expect(noticeInSpanish("A new order at Mimi's Kitchen is waiting on you. Next: accept or decline it by 3:40 PM today, or it drops and the buyer's hold is released."))
      .toContain("hoy antes de las 3:40 PM");
  });
  it("GUARD: every literal Shops notice title in a newest shop function body has a Spanish shape", () => {
    const DEFS = effectiveDefs("supabase/migrations");
    const re = /declutter_notify(?:_strict)?\(\s*[^,]+,\s*'[^']*',\s*'([^']+)',[\s\S]*?'\/shops\//g;
    const titles = new Set<string>();
    for (const [name, d] of DEFS) {
      if (!/^shops?_/.test(name)) continue;
      for (const m of d.stmt.matchAll(re)) titles.add(m[1].replace(/''/g, "'"));
    }
    expect(titles.size).toBeGreaterThan(60);
    expect([...titles].filter((t) => noticeInSpanish(t) === t)).toEqual([]);
  });

  it("the words match what the newest functions write", () => {
    const DEFS = effectiveDefs("supabase/migrations");
    expect(DEFS.get("sweep_needs_you_reminders")?.stmt).toContain("format('A new order at %s is waiting on you. Next: accept or decline it by %s, or it drops and the buyer''s hold is released.', r.what, v_by)");
    expect(DEFS.get("shop_settle_no_show")?.stmt).toContain("format('The shop says you did not pick up your order for %s. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. You didn''t answer in 48 hours, so it is final. If you did pick it up, contact Louisiana Helpr support.',");
  });
});

describe("SHO-481: Download my data carries the Shops money and shop details", () => {
  // Backend proof: src/test/pglite/exportShopsMoneyAndDetails.pglite.mjs (NEW_MIGRATION=skip is red).
  it("the newest export_my_data has each section, without the Stripe ids", () => {
    const body = blankSqlComments(effectiveDefs("supabase/migrations").get("export_my_data")?.stmt ?? "").replace(/\s+/g, " ");
    for (const k of ["shop_payouts", "shop_refunds", "shop_hand_refunds", "shop_delivery_refunds", "shop_hours", "shop_faqs", "shop_item_variants"]) {
      expect(body, k).toContain(`jsonb_build_object('${k}',`);
    }
    expect(body).toContain("to_jsonb(t) - 'stripe_transfer_id' - 'last_error' - 'review_reason'");
    expect(body).toContain("FROM public.shop_payouts t WHERE t.order_id IN (SELECT o.id FROM public.shop_orders o WHERE o.seller_id = v_uid))");
  });
});

describe("SHO-485: a gift-card order's capture notice says what the gift and the card each paid", () => {
  // Backend proof: src/test/pglite/shopsGiftCapturedWords.pglite.mjs (NEW_MIGRATION=skip is red).
  it("the newest shop_order_captured computes the card part as total + setup fee - gift", () => {
    const f = blankSqlComments(effectiveDefs("supabase/migrations").get("shop_order_captured")?.stmt ?? "").replace(/\s+/g, " ");
    expect(f).toContain("v_card := GREATEST(o.total_cents + v_fee - v_gift, 0);");
    expect(f).toContain("Your gift balance paid all $%s.");
    expect(f).toContain("$%s came from your gift balance and $%s was charged to your card%s.");
  });
});
