/**
 * Fix queue 1203, packet Q2-05 (Shops: admin screens that touch Shops, and the shop's money lines).
 *
 * SQL behaviour runs verbatim in src/test/pglite/fixQueueQ205.pglite.mjs (ALL PASS; 20 FAILED with NEW_MIGRATION=skip):
 *   SHO-228  my_badge_reads' shop_orders rows carry fulfillment + delivery_cents (20261206201702).
 *   SHO-256  shop_delivery_open_task keeps the Helpr task open to the eve of the ready date (20261206201740).
 *   SHO-418  strike notices name the reason and link the side's strikes page; admin notes reach the member (20261206202741).
 *
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts |         money: formatCents(shopGetsCents(o)), |         money: formatCents(o.total_cents),
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts |         meta: Number.isFinite(due) ? `${tr("todo.shopSide")} · ${by(due)}` : tr("todo.shopMeta"), |         meta: tr("todo.shopMeta"),
 * @mutate src/lib/i18n/enShopsBrowse.ts | once it's set up and nothing is holding it. | on the next payout run.
 * @mutate src/lib/shops/shopGets.ts |   return o.items_cents + (o.fulfillment === "shop_delivers" ? o.delivery_cents ?? 0 : 0); |   return o.items_cents;
 * @mutate src/lib/shops/handover.ts |     case "held_for_review": return t("shb.payout.heldForReview", { amount: dollars(p.amount_cents), debt }); |
 * @mutate src/components/shops/ShopHandoverActions.tsx |   if (side === "shop" && order.status === "cancelled" && shopPayoutLineShows(order)) { |   if (false) {
 * @mutate supabase/migrations/20261206201740_shops_helpr_task_open_until_eve.sql | ((o.ready_date - 1)::timestamp | ((o.ready_date - 9)::timestamp
 * @mutate src/components/shops/ShopMyOrdersView.tsx |       <ShopMyStrikes />\n |
 * @mutate src/components/shops/ShopMyStrikes.tsx | {s.member_note && | {false &&
 * @mutate supabase/migrations/20261217014349_shops_cancel_refund_words_and_emails.sql |       CASE WHEN p_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END); |       '/shops/orders');
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
const handover = vi.hoisted(() => ({
  fetchHandovers: vi.fn(async () => new Map()),
  fetchMyShopPayouts: vi.fn(async (_ids: string[]) => [] as unknown[]),
}));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
const strikes = vi.hoisted(() => ({ fetchMyShopStrikes: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), ...strikes }));

import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enHome";
import { t } from "@/lib/i18n/language";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { esHome } from "@/lib/i18n/esHome";
import { esTodos } from "@/lib/i18n/esTodos";
import { deriveNeedsYouTodos } from "@/pages/home/homeDashboard/needsYouTodos";
import { shopGetsCents } from "@/lib/shops/shopGets";
import { payoutText, shopPayoutLineShows, type ShopPayout } from "@/lib/shops/handover";
import { ShopHandoverActions } from "@/components/shops/ShopHandoverActions";
import type { ShopOrder } from "@/lib/shops/orders";
import ShopMyStrikes from "@/components/shops/ShopMyStrikes";
import { MemoryRouter } from "react-router-dom";

const ROOT = resolve(__dirname, "../../..");
const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  handover.fetchMyShopPayouts.mockReset();
  handover.fetchMyShopPayouts.mockImplementation(async () => []);
});

const heldOrder = (over: Partial<ShopOrder> = {}) => ({
  id: "o1", status: "held", accept_by: "2099-01-01T00:00:00Z", items_cents: 2000, total_cents: 2271, premium_cents: 113, tax_cents: 158,
  fulfillment: "pickup", delivery_cents: 0, shop_order_lines: [{ title: "King cake" }], ...over,
}) as unknown as ShopOrder;
const shopTodo = (o: ShopOrder) => deriveNeedsYouTodos({ postedJobs: [], pendingApplicantCounts: {}, appliedApps: [], shopOrders: [o], backout: new Map() })
  .find((x) => x.section === "shops");

describe("Q2-05 SHO-228: Home's shop to-do shows what the shop gets", () => {
  it("SHO-228: a $20 order the buyer paid $22.71 for shows $20.00, labelled as the shop's price", () => {
    const td = shopTodo(heldOrder());
    expect(td?.money).toBe("$20.00");
    expect(td?.moneyLabel).toBe("yourPrice");
    expect(t("home.yourPrice", { amount: "$20.00" })).toBe("$20.00 your price");
    expect(esHome["home.yourPrice"]).toBe("{amount} su precio");
  });

  it("SHO-228: the to-do carries the 24-hour answer deadline in the Declutter to-do's words", () => {
    const due = "2099-01-02T15:12:00Z"; // Fri Jan 2 2099, 9:12 AM in Louisiana
    expect(shopTodo(heldOrder({ accept_by: due }))?.meta).toMatch(/^Your shop · by Fri 9:12\sAM$/);
    expect(shopTodo(heldOrder({ accept_by: null }))?.meta).toBe("Your shop · waiting for your answer");
    expect(esTodos["todo.shopSide"]).toBe("Su tienda");
  });

  it("SHO-228: a shop-delivered order adds the shop's own delivery fee; a Helpr delivery's price is never the shop's", () => {
    expect(shopTodo(heldOrder({ fulfillment: "shop_delivers", delivery_cents: 500, total_cents: 2771 } as Partial<ShopOrder>))?.money).toBe("$25.00");
    expect(shopTodo(heldOrder({ fulfillment: "helpr_delivers", delivery_cents: 800, total_cents: 3071 } as Partial<ShopOrder>))?.money).toBe("$20.00");
    expect(shopGetsCents({ items_cents: 1500, fulfillment: "shop_delivers", delivery_cents: null })).toBe(1500);
  });

  it("SHO-228: the order card and Home use the one rule, Home prints the label, and the badge read returns the two columns", () => {
    expect(src("src/components/shops/ShopOrderCard.tsx")).toMatch(/const shopGets = shopGetsCents\(order\);/);
    for (const f of ["src/pages/home/HomeDashboard.tsx", "src/pages/home/homeDashboard/homeFirstExtras.tsx"]) {
      expect(src(f), f).toMatch(/moneyLabel === "yourPrice" \? "home\.yourPrice" : "home\.orderTotal"/);
    }
    const badge = flat("my_badge_reads");
    expect(badge).toMatch(/'fulfillment', so\.fulfillment, 'delivery_cents', so\.delivery_cents/);
    expect(DEFS.get("my_badge_reads")?.file).toMatch(/_sho241_sho230_badge_reads_shop_parts\.sql$/); // SHO-228 (20261206201702), restated by DEC-465 (seller_asks), then SHO-241/230
  });
});

describe("Q2-05 SHO-256: a Helpr delivery task stays open until the eve of the ready date", () => {
  it("SHO-256: open_until is least(latest pickup, greatest(now + 48 h, the day before the ready date at 8 PM))", () => {
    const def = flat("shop_delivery_open_task");
    expect(DEFS.get("shop_delivery_open_task")?.file).toMatch(/_shops_helpr_task_open_until_eve\.sql$/);
    expect(def).toContain("least(v_latest, greatest(now() + interval '48 hours', ((o.ready_date - 1)::timestamp + interval '20 hours') AT TIME ZONE 'America/Chicago'))");
    expect(def).not.toContain("least(now() + interval '48 hours', v_latest)");
  });
});

const payout = (over: Partial<ShopPayout>): ShopPayout => ({
  id: "p1", order_id: "o1", items_cents: 2000, debt_cents: 0, setup_fee_cents: 0, amount_cents: 2000, status: "pending", attempts: 0,
  created_at: "2026-12-01T00:00:00Z", executed_at: null, ...over,
});

describe("Q2-05 SHO-258: the shop's payout line always has words", () => {
  it("SHO-258: every payout status has a line (held for review and paid by hand were blank)", () => {
    const statuses: ShopPayout["status"][] = ["pending", "succeeded", "failed", "nothing_due", "held_for_review", "settled_by_hand"];
    for (const s of statuses) expect(payoutText(payout({ status: s })).length, s).toBeGreaterThan(10);
    expect(payoutText(payout({ status: "held_for_review" }))).toBe("$20.00 is owed to you. Louisiana Helpr is checking this payout before it's sent. We'll tell you when it goes out.");
    expect(payoutText(payout({ status: "settled_by_hand" }))).toBe("$20.00 was sent to you by Louisiana Helpr.");
    expect(statuses.length).toBeGreaterThan(5);
  });

  it("SHO-258: 'pending' no longer reads as if the shop still has a setup step; it is true either way", () => {
    const line = payoutText(payout({ status: "pending" }));
    // Review: true in every pending case (payout setup, an admin payout hold, a review); never promises the next run.
    expect(line).toBe("$20.00 is owed to you. We send it to your payout account once it's set up and nothing is holding it.");
    expect(line).not.toMatch(/next payout run/);
    expect(esShopsBrowse["shb.payout.pending"]).toBe("Se le deben {amount}{debt}. Lo enviamos a su cuenta de pagos cuando esté lista y nada lo detenga.");
    // The card-fee debt still reads in the line.
    expect(payoutText(payout({ status: "pending", debt_cents: 150, amount_cents: 1850 }))).toMatch(/^\$18\.50 is owed to you \(\$1\.50 card processing cost you owed was taken out\)\. /);
    expect(esShopsBrowse["shb.payout.pending"]).toMatch(/\{amount\}\{debt\}/);
    expect(esShopsBrowse["shb.payout.heldForReview"]).toMatch(/\{amount\}\{debt\}/);
  });

  it("SHO-258: a late cancel or no-show the shop is paid for shows the payout line the dashboard hands it (no read of its own)", async () => {
    expect(shopPayoutLineShows({ status: "cancelled", close_reason: "buyer_no_show" })).toBe(true);
    expect(shopPayoutLineShows({ status: "cancelled", close_reason: "buyer_cancelled_late" })).toBe(true);
    expect(shopPayoutLineShows({ status: "cancelled", close_reason: "buyer_cancelled" })).toBe(false);
    const order = { id: "o9", status: "cancelled", close_reason: "buyer_no_show", ready_date: "2026-12-01", captured_at: "2026-11-30T00:00:00Z",
      handover_mode: "in_person", fulfillment: "pickup", items_cents: 2400, shop_order_lines: [] } as unknown as ShopOrder;
    wrap(<ShopHandoverActions order={order} side="shop" userId="u1" payout={payout({ order_id: "o9", status: "succeeded", amount_cents: 2400 })} />);
    await waitFor(() => expect(screen.getByTestId("shop-payout-line").textContent).toBe("$24.00 sent to your payout account."));
    // Review: the card never sends its own shop_payouts request (one read for the whole dashboard, q2-05-dashboard.test.tsx).
    expect(handover.fetchMyShopPayouts).not.toHaveBeenCalled();
  });

  it("SHO-258: the payouts read is by order id (no newest-100 cut), and the dashboard mounts the line on paid cancels", () => {
    const h = src("src/lib/shops/handover.ts");
    expect(h).toMatch(/\.in\("order_id", orderIds\)/);
    expect(h).not.toMatch(/from\("shop_payouts"\)[\s\S]{0,300}\.limit\(100\)/);
    expect(src("src/components/shops/ShopDashboardView.tsx")).toMatch(/shopPayoutLineShows\(o\) && <ShopHandoverActions/);
    expect(src("src/components/shops/ShopHandoverActions.tsx")).not.toMatch(/fetchMyShopPayouts/);
  });
});

describe("Q2-05 SHO-418: a strike says why, and its notice opens a page that shows it", () => {
  it("SHO-418: My orders mounts the strike list (the buyer's strike notice links /shops/orders)", () => {
    const view = src("src/components/shops/ShopMyOrdersView.tsx");
    expect(view).toMatch(/import ShopMyStrikes from "\.\/ShopMyStrikes";/);
    expect(view).toMatch(/<ShopsPausedNotice \/>[\s{}]*<ShopMyStrikes \/>/);
  });

  it("SHO-418: an admin strike shows the admin's note, and every strike list offers support", async () => {
    strikes.fetchMyShopStrikes.mockImplementation(async () => [
      { id: "k1", offender_side: "buyer", reason: "admin_strike", given_at: "2026-12-01T00:00:00Z", expires_at: "2027-12-01T00:00:00Z", member_note: "Kept the order and asked for a refund twice" },
      { id: "k2", offender_side: "buyer", reason: "buyer_no_show", given_at: "2026-12-02T00:00:00Z", expires_at: "2027-12-02T00:00:00Z", member_note: null },
    ]);
    wrap(<MemoryRouter><ShopMyStrikes /></MemoryRouter>);
    expect((await screen.findByTestId("shop-strike-note")).textContent).toBe("Louisiana Helpr's note: Kept the order and asked for a refund twice");
    expect(screen.getAllByTestId("shop-strike-note")).toHaveLength(1);
    const support = screen.getByTestId("shop-strike-support") as HTMLAnchorElement;
    expect(support.textContent).toBe("Think this is wrong? Contact support");
    expect(support.getAttribute("href")).toBe("/support?topic=message&subject=Shops%20strike");
    expect(esShopsBrowse["shb.strike.note"]).toMatch(/\{note\}/);
  });

  it("SHO-418: the notices link each side's own strikes page and name the reason; the admin dialog says the member sees the note", () => {
    const give = flat("shop_give_strike");
    // SHO-315 (ml-sho-04) restated it with one strike wording; the SHO-418 parts below still stand.
    expect(DEFS.get("shop_give_strike")?.file).toMatch(/_shops_cancel_refund_words_and_emails\.sql$/);
    expect(give).toContain("CASE WHEN p_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END");
    expect(give).toContain("WHEN 'admin_strike' THEN 'given by Louisiana Helpr support'");
    expect(flat("shops_admin_remove_strike")).toContain("CASE WHEN s.offender_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END");
    expect(flat("shops_admin_give_strike")).toContain("UPDATE public.shop_strikes SET member_note = v_note WHERE id = v_id;");
    expect(flat("shops_my_strikes")).toMatch(/s\.member_note/);
    expect(src("src/components/admin/AdminShopsOrders.tsx")).toMatch(/They see your note as the reason for the strike\./);
  });
});
