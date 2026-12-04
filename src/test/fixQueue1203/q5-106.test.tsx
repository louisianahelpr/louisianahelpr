/**
 * Fix queue 1203 Q5-106 (Shops trust) + Q5-103 (Shops custom requests), one branch.
 *
 * SQL behaviour is proved in PGlite (each red on NEW_MIGRATION=skip):
 *   src/test/pglite/shopsReviewsMineWindow.pglite.mjs       SHO-430, SHO-428, SHO-436 (20261204071406)
 *   src/test/pglite/shopsCustomRequestNameReopen.pglite.mjs SHO-334, SHO-350 (20261204071812)
 *   src/test/pglite/shopsPermitEdgeCases.pglite.mjs         SHO-426 (20261204072233)
 * This file pins the screens and the wiring around them.
 *
 * @mutate src/components/shops/ShopReviews.tsx |                   {r.mine ? ( |                   {false ? (
 * @mutate src/components/shops/ShopReviews.tsx | <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setOpen(true)} data-shop-review-open=""> | <Button type="button" className="w-full sm:w-auto" onClick={() => setOpen(true)} data-shop-review-open="">
 * @mutate src/components/shops/ShopCustomRequestsList.tsx |       {side === "buyer" && r.status === "quoted" && r.reopened && ( |       {false && (
 * @mutate src/components/shops/ShopMyOrdersView.tsx |       ) : orders.isLoading \|\| requests.isLoading \|\| !user ? ( |       ) : orders.isLoading \|\| !user ? (
 * @mutate src/components/shops/ShopDashboardView.tsx |   const requestsFirstLoad = requests.isLoading && requests.errorUpdateCount === 0; |   const requestsFirstLoad = requests.isLoading;
 * @mutate src/lib/shops/errors.ts |   review_window_closed: "shb.err.reviewWindowClosed", |   review_window_closed_off: "shb.err.reviewWindowClosed",
 * @mutate supabase/migrations/20261204085809_shops_chargeback_on_every_order.sql |    WHERE stripe_payment_intent_id = p_payment_intent_id; |    WHERE stripe_payment_intent_id = p_payment_intent_id AND is_digital;
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  reviews: { rating: null, review_count: 2, reviews: [] as unknown[] } as Record<string, unknown>,
  myReview: null as unknown,
  requests: [] as unknown[],
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/shops/reviews", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/reviews")>()),
  fetchShopReviews: async () => state.reviews,
  fetchMyOrderReview: async () => state.myReview,
}));
vi.mock("@/lib/shops/customRequests", () => ({ fetchMyCustomRequests: async () => state.requests }));

import { ShopOrderReview, ShopReviewsCard } from "@/components/shops/ShopReviews";
import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { shopsErrorMessage, SHOPS_ERROR_COPY, SHOPS_ERROR_KEYS } from "@/lib/shops/errors";
import { SHOPS_RPC_ERROR_COPY } from "@/lib/shops/rpcErrorCopy";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const read = (p: string) => readFileSync(p, "utf8");
const MIG = "supabase/migrations/";
function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const review = (over: Record<string, unknown>) => ({ id: "r", stars: 5, comment: "Lovely", created_at: "2026-11-20T15:00:00Z", ...over });
const req = (over: Record<string, unknown>) => ({
  id: "q", shop_id: "s1", shop_name: "Bayou Bakes", role: "shop", description: "A birthday cake", wanted_date: null,
  payment_plan: "full_hold", status: "requested", quote_cents: null, quote_note: null, quoted_at: null, expires_at: null,
  created_at: "2026-11-10T15:00:00Z", ...over,
});

describe("SHO-430: the member's own review says Your review and has no Report", () => {
  it("SHO-430 own row: Your review, no Report; another row keeps Report", async () => {
    state.reviews = { rating: null, review_count: 2, reviews: [review({ id: "mine", mine: true, comment: "Mine" }), review({ id: "theirs", mine: false, comment: "Theirs" })] };
    wrap(<ShopReviewsCard shopId="s1" />);
    const mineRow = (await screen.findByText("Mine")).closest("li") as HTMLElement;
    const theirRow = screen.getByText("Theirs").closest("li") as HTMLElement;
    expect(within(mineRow).getByText("Your review")).toBeInTheDocument();
    expect(mineRow.querySelector('[data-report="shop_review"]')).toBeNull();
    expect(theirRow.querySelector('[data-report="shop_review"]')).not.toBeNull();
    expect(esShopsBrowse["shb.rev.yours"]).toBe("Su reseña");
  });
  it("SHO-430 the read returns a 'mine' flag, never the reviewer's id", () => {
    const sql = read(MIG + "20261204071406_shops_reviews_mine_window_and_sent_line.sql");
    expect(sql).toContain("'mine', x.reviewer_id IS NOT DISTINCT FROM v_uid,");
    expect(sql).not.toMatch(/'reviewer_id',/);
  });
});

describe("SHO-436: Leave a review is an outline pill beside Message, and the sent line says what you gave", () => {
  beforeEach(() => { state.myReview = null; });
  it("SHO-436 the button is outline, small and rounded, not a full-width primary button", async () => {
    state.myReview = { side: "buyer", can_review: true, mine: null };
    wrap(<ShopOrderReview orderId="o1" handedOver />);
    const btn = await screen.findByRole("button", { name: "Leave a review" });
    expect(btn.className).toContain("rounded-full");
    expect(btn.className).not.toContain("w-full");
    expect(btn.querySelector("svg")).not.toBeNull();
  });
  it("SHO-436 a public review: You gave (stars). It's on the shop's page.", async () => {
    state.myReview = { side: "buyer", can_review: false, mine: { stars: 4, comment: null, created_at: "x", public: true, shows_on: "2026-11-30" } };
    wrap(<ShopOrderReview orderId="o1" handedOver />);
    const line = await screen.findByText("It's on the shop's page.");
    const p = line.closest("[data-shop-review-sent]") as HTMLElement;
    expect(p.textContent).toContain("You gave");
    expect(within(p).getByRole("img", { name: "4 of 5 stars" })).toBeInTheDocument();
  });
  it("SHO-436 the shop's public review counts in the buyer's rating", async () => {
    state.myReview = { side: "shop", can_review: false, mine: { stars: 5, comment: null, created_at: "x", public: true, shows_on: "2026-11-30" } };
    wrap(<ShopOrderReview orderId="o1" handedOver />);
    expect(await screen.findByText("It counts in the buyer's rating.")).toBeInTheDocument();
  });
  it("SHO-436 a hidden review names the day it shows", async () => {
    state.myReview = { side: "buyer", can_review: false, mine: { stars: 3, comment: null, created_at: "x", public: false, shows_on: "2026-12-18" } };
    wrap(<ShopOrderReview orderId="o1" handedOver />);
    expect(await screen.findByText("It shows once they review too, or on December 18.")).toBeInTheDocument();
    expect(screen.queryByText(enShopsBrowse["shb.rev.sent"])).toBeNull();
  });
  it("SHO-436 the order card puts Message and the review in one wrapping row", () => {
    const src = read("src/components/shops/ShopOrderCard.tsx");
    expect(src.match(/<div className="flex flex-wrap items-start gap-2 empty:hidden">\s*\{order\.buyer_id (?:&&|\?) <ShopOrderMessageButton/g)?.length).toBe(2);
  });
});

describe("SHO-428: reviews close after 30 days and during a problem or chargeback", () => {
  it("SHO-428 leave refuses review_window_closed; my-order-review says can_review false the same way; words for the refusal", () => {
    const sql = read(MIG + "20261204071406_shops_reviews_mine_window_and_sent_line.sql");
    expect(sql).toMatch(/IF NOT public\.shop_order_review_window_open\(o\.id\) THEN\s+RAISE EXCEPTION 'review_window_closed'/);
    expect(sql).toContain("'can_review', o.handed_over_at IS NOT NULL AND r.id IS NULL AND public.shop_order_review_window_open(o.id),");
    expect(sql).toContain("o.handed_over_at >= now() - interval '30 days'");
    expect(sql).toMatch(/IF p_order_id IS NULL THEN\s+RETURN false;/);
    expect(read("src/lib/shops/rpcErrorCopy.ts")).toContain("review_window_closed: SC.review_window_closed,");
    expect(SHOPS_ERROR_COPY.review_window_closed).toBe(enShopsBrowse["shb.err.reviewWindowClosed"]);
    expect(SHOPS_RPC_ERROR_COPY.shops_leave_review.review_window_closed).toBe(SHOPS_ERROR_COPY.review_window_closed);
    expect(read("scripts/ci/null-arg-validators.sql")).toContain("('shop_order_review_window_open', 'allow',");
  });

  it("SHO-428 the refusal reads in Spanish for a Spanish member", async () => {
    expect(SHOPS_ERROR_KEYS.review_window_closed).toBe("shb.err.reviewWindowClosed");
    expect(esShopsBrowse["shb.err.reviewWindowClosed"]).toMatch(/^Las reseñas de este pedido están cerradas\./);
    try {
      setLang("es");
      await ensureLangLoaded();
      // The RPC path hands the English line over as userMessage (rpcErrorCopy); the member reads it in Spanish.
      const err = { message: "review_window_closed", userMessage: SHOPS_RPC_ERROR_COPY.shops_leave_review.review_window_closed };
      expect(shopsErrorMessage(err)).toBe(esShopsBrowse["shb.err.reviewWindowClosed"]);
      expect(shopsErrorMessage(new Error("review_window_closed"))).toBe(esShopsBrowse["shb.err.reviewWindowClosed"]);
    } finally {
      __resetLangForTests();
    }
    expect(shopsErrorMessage(new Error("review_window_closed"))).toBe(enShopsBrowse["shb.err.reviewWindowClosed"]);
  });

  it("SHO-428 a chargeback is recorded on every Shops order, not only downloads, and closes its reviews", () => {
    const sql = read(MIG + "20261204085809_shops_chargeback_on_every_order.sql");
    expect(sql).toContain("ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS chargeback_at timestamptz;");
    // The new UPDATE matches the payment with no is_digital filter.
    expect(sql).toMatch(/SET chargeback_at = CASE WHEN p_event = 'won' THEN NULL ELSE COALESCE\(chargeback_at, now\(\)\) END\s+WHERE stripe_payment_intent_id = p_payment_intent_id;/);
    expect(sql).toContain("AND o.chargeback_at IS NULL");
    // Both stripe-webhook dispute handlers already call this RPC (opened, then lost / won).
    const created = read("supabase/functions/stripe-webhook/handlers/chargeDisputeCreated.ts");
    const closed = read("supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts");
    expect(created).toContain('await shopDigitalDisputeEvent(supabase, disputePiId, "opened", logStep);');
    expect(closed).toContain("if (digitalEvent) await shopDigitalDisputeEvent(supabase, closedPiId, digitalEvent, logStep);");
    expect(read("supabase/functions/stripe-webhook/handlers/_shopDigitalDispute.ts")).toContain('supabase.rpc("shop_digital_dispute_event"');
  });
});

describe("SHO-426: permit edge cases", () => {
  it("SHO-426 approve refuses an expired permit, the stored file is checked, owners are reminded, the cron runs the reminders", () => {
    const sql = read(MIG + "20261204072233_shops_permit_edge_cases.sql");
    expect(sql).toMatch(/IF p_approve AND r\.expires_on < \(now\(\) AT TIME ZONE 'America\/Chicago'\)::date THEN\s+RAISE EXCEPTION 'permit_expired'/);
    expect(sql).toContain("rtrim(left(btrim(p_note), 300), '.') || '.'");
    expect(sql).toContain("COALESCE((o.metadata ->> 'size')::bigint, 0) BETWEEN 1 AND 10485760");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.shop_permit_expiry_reminders()");
    expect(read("supabase/functions/declutter-money/index.ts")).toContain('await admin.rpc("shop_permit_expiry_reminders", {})');
    expect(read("src/components/admin/adminRpcErrorCopy.ts")).toContain("permit_expired: ");
  });
  it("SHO-426 the date input starts at today and the turn-down line has one period", () => {
    const src = read("src/components/shops/ShopPermitSection.tsx");
    expect(src).toContain('type="date" className="min-w-0" min={todayIso()}');
    expect(src).toContain('.trim().replace(/\\.+$/, "")}. Send a new copy below.');
  });
});

describe("SHO-334 / SHO-346 / SHO-412 / SHO-338 / SHO-350: the custom request card", () => {
  it("SHO-334: the shop sees the buyer's first name, falling back to A buyer's request", async () => {
    state.requests = [req({ id: "a", buyer_first_name: "Ann", description: "Ann ask" }), req({ id: "b", buyer_first_name: null, description: "No name ask", created_at: "2026-11-11T15:00:00Z" })];
    wrap(<ShopCustomRequestsList side="shop" />);
    expect(await screen.findByText("Ann's request")).toBeInTheDocument();
    expect(screen.getByText("A buyer's request")).toBeInTheDocument();
    expect(esShopsBrowse["shb.req.named"]).toBe("Pedido de {name}");
    expect(read(MIG + "20261204071812_shops_custom_request_name_and_reopened.sql")).toContain("public.declutter_names_hidden(s.owner_id, r.buyer_id) THEN NULL");
  });
  it("SHO-346 / SHO-412: status pill, deadline on its own line, Message in the action row with the same pill shape", async () => {
    state.requests = [req({ id: "a" })];
    wrap(<ShopCustomRequestsList side="shop" />);
    const card = (await screen.findByText("A birthday cake")).closest("li") as HTMLElement;
    expect(within(card).getByTestId("shop-order-status").textContent).toBe("New request");
    expect(within(card).getByText("Answer by November 17")).toBeInTheDocument();
    const send = within(card).getByRole("button", { name: "Send a price" });
    const msg = within(card).getByRole("button", { name: "Message the buyer" });
    const row = send.parentElement as HTMLElement;
    expect(row.contains(msg)).toBe(true);
    for (const b of within(row).getAllByRole("button")) expect(b.className).toContain("rounded-full");
  });
  it("SHO-338: a priced request is turned down, not withdrawn, and the dialog says so", async () => {
    state.requests = [req({ id: "a", role: "buyer", status: "quoted", quote_cents: 4000, quoted_at: "2026-11-10T15:00:00Z", expires_at: "2026-11-17T15:00:00Z" })];
    wrap(<ShopCustomRequestsList side="buyer" />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn down price" }));
    expect(await screen.findByText("Turn down this price?")).toBeInTheDocument();
    expect(screen.getByText(/You won't be able to order this price\. The shop is told\./)).toBeInTheDocument();
    expect(screen.queryByText(/The shop won't send a price for it/)).toBeNull();
  });
  it("SHO-338: the shop takes back a price it sent", async () => {
    state.requests = [req({ id: "a", status: "quoted", quote_cents: 4000, quoted_at: "2026-11-10T15:00:00Z", expires_at: "2026-11-17T15:00:00Z" })];
    wrap(<ShopCustomRequestsList side="shop" />);
    fireEvent.click(await screen.findByRole("button", { name: "Take back price" }));
    expect(await screen.findByText("Take back your price?")).toBeInTheDocument();
    expect(screen.getByText("The buyer is told they can't order it. This can't be undone.")).toBeInTheDocument();
  });
  it("SHO-350: a reopened price says the last order didn't go through", async () => {
    state.requests = [req({ id: "a", role: "buyer", status: "quoted", quote_cents: 4000, quoted_at: "2026-11-10T15:00:00Z", expires_at: "2026-11-17T15:00:00Z", reopened: true })];
    wrap(<ShopCustomRequestsList side="buyer" />);
    expect((await screen.findByTestId("shop-custom-request-reopened")).textContent).toBe(enShopsBrowse["shb.req.reopened"]);
  });
});

describe("SHO-347: requests never pop in above the orders", () => {
  it("SHO-347 My orders and the Shop dashboard wait for the custom requests before the first paint", () => {
    const mine = read("src/components/shops/ShopMyOrdersView.tsx");
    expect(mine).toContain('useQuery({ queryKey: ["shops", "custom-requests"], queryFn: fetchMyCustomRequests, enabled: !paused })');
    expect(mine).toContain(") : orders.isLoading || requests.isLoading || !user ? (");
    const dash = read("src/components/shops/ShopDashboardView.tsx");
    expect(dash).toContain("(orders.isLoading || requestsFirstLoad || !payoutSettled)");
    // Review 12-04: a failed read never holds the page (the list below refetches on mount; waiting again looped).
    // Behaviour: src/components/shops/shopOrderScreens.test.tsx, whose requests read fails, renders the dashboard.
    expect(dash).toContain("const requestsFirstLoad = requests.isLoading && requests.errorUpdateCount === 0;");
  });
});

describe("SHO-349: custom-order wording is current", () => {
  it("SHO-349 settings sub-line and Edit shop hint", () => {
    expect(enShopsBrowse["shb.set.customSub"]).toBe("Let buyers ask you for something made to order. Requests show under Needs you; answer each within 7 days with a price or a no.");
    expect(esShopsBrowse["shb.set.customSub"]).toContain("Le necesitan");
    expect(enShopsBrowse["shb.edit.customHint"]).toBe("Buyers ask from your shop page, and you answer with a price from your Shop tab.");
    const edit = read("src/components/shops/ShopEditView.tsx");
    expect(edit).toContain('{t("shb.edit.customHint")}');
    expect(edit).not.toContain("How they pay is on your dashboard");
  });
});
