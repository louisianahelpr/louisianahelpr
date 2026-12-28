/**
 * Fix queue 1203, Q4-47 (Declutter: Selling tab and seller tools). Layout findings: q4-47-dash.test.tsx.
 *
 * @mutate src/components/declutter/SellingHome.tsx |   if (rows.length === 0 && (!h \|\| !anyActivity(h))) return null; |   if (!h \|\| !anyActivity(h)) return null;
 * @mutate src/components/declutter/SellingHome.tsx |   if (!h \|\| !anyNumbers(h)) return null; |   if (!h \|\| !anyActivity(h)) return null;
 * @mutate src/components/declutter/ShopSaleCard.tsx |   if (onlyIfSet && !s) return null; |
 * @mutate src/components/declutter/DeclutterEditListing.tsx | const startWays: SellerHandover[] = item.handovers?.length ? item.handovers : item.porch_ok ? ["porch"] : []; | const startWays: SellerHandover[] = item.porch_ok ? ["porch"] : [];
 * @mutate src/components/declutter/AwayMode.tsx |         {(handOver > 0 \|\| paying > 0) && ( |         {false && (
 * @mutate src/lib/declutter/sellerTools.ts |     if (now !== undefined && now < i.current_price_cents) continue; |     continue;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const st = vi.hoisted(() => ({
  home: null as unknown,
  homeFails: false,
  away: null as null | { back_on: string },
  sale: null as unknown,
  saleFails: false,
  cart: [] as Record<string, unknown>[],
  handovers: ["porch", "meetup"] as string[] | null,
  handoversHang: false,
  handoversFail: false,
  edits: [] as unknown[],
  rpcCount: 0,
  rpcs: [] as [string, unknown][],
  rpcLost: false,
  after: [] as { id: string; current_price_cents: number }[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, in: async () => ({ data: st.after, error: null }) };
  const storage = { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x.test/${path}` } }) }) };
  return { supabase: { storage, rpc: async (fn: string, args: unknown) => {
    st.rpcs.push([fn, args]);
    const lost = st.rpcLost; // the server did it, the answer never came
    st.rpcLost = false;
    return lost ? { data: null, error: { message: "TypeError: Failed to fetch" } } : { data: st.rpcCount, error: null };
  }, from: () => chain, auth: { getSession: async () => ({ data: { session: null } }) } } };
});
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchSellingHome: async () => { if (st.homeFails) throw new Error("boom"); return st.home; },
  fetchMyAway: async () => st.away,
  fetchMyShopSale: async () => { if (st.saleFails) throw new Error("boom"); return st.sale; },
  fetchMyCart: async () => st.cart,
  fetchItemHandovers: () => (st.handoversHang ? new Promise(() => {}) : st.handoversFail ? Promise.reject(new Error("boom")) : Promise.resolve(st.handovers)),
  fetchPhotos: async () => [{ id: "p1", item_id: "i1", storage_path: "u1/declutter/i1/a.jpg", position: 0 }],
  fetchMyPickupWindows: async () => [],
  editListing: async (...a: unknown[]) => { st.edits.push(a); return "live"; },
}));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("@/components/declutter/useOpenProblems", () => ({ useOpenProblems: () => new Set<string>() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/components/declutter/SellPorchDays", () => ({ SellPorchDays: () => null }));

import { SellingTodo, SellingWeek } from "@/components/declutter/SellingHome";
import { ShopSaleCard } from "@/components/declutter/ShopSaleCard";
import { AwayCard } from "@/components/declutter/AwayMode";
import { DeclutterEditListing } from "@/components/declutter/DeclutterEditListing";
import { BulkBar, skipWords } from "@/components/declutter/BulkActions";
import { bulkDiscountSkips } from "@/lib/declutter/sellerTools";
import { toast } from "sonner";
import { TAX_TICK_LABEL } from "@/components/declutter/TaxStatements";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const quietHome = { week: { sales: 0, earnings_cents: 0, views: 0, saves: 0 }, last_week: { sales: 0, earnings_cents: 0, views: 0, saves: 0 }, todo: { to_relist: 0, price_drops: 0, savers_to_offer: 0 }, live_count: 0, live_value_cents: 0 };

beforeEach(() => {
  Object.assign(st, { home: quietHome, homeFails: false, away: null, sale: null, saleFails: false, cart: [], handovers: ["porch", "meetup"], handoversHang: false, handoversFail: false, edits: [], rpcCount: 0, rpcs: [], rpcLost: false, after: [] });
  vi.mocked(toast).mockClear();
});
afterEach(cleanup);

describe("Q4-47 Selling tab and seller tools", () => {
  it("DEC-346: the To do card keeps the hand-over and offer rows when the Selling-home read fails", async () => {
    st.homeFails = true;
    wrap(<SellingTodo todo={{ sellerOffers: 1, salesOpen: 1 } as never} handOver={1} userId="u1" onPick={() => {}} />);
    expect(await screen.findByText(enDeclTop5["dt5.home.handover1"])).toBeInTheDocument();
    expect(screen.getByText(enDeclTop5["dt5.home.offers1"])).toBeInTheDocument();
  });

  // Train 12-12: DEC-367 (newer) took trade offers off the To do while away (the listing is paused, so the trade card
  // says "put it back on sale to accept"); this DEC-346 case follows it. The read-fails case above is unchanged.
  it("DEC-346 + DEC-367: in away mode a waiting trade offer is not a To do row (the trade card says to put it back on sale)", async () => {
    st.away = { back_on: "2026-12-20" };
    wrap(<SellingTodo todo={{ sellerOffers: 1, salesOpen: 0 } as never} handOver={0} asks={{ questions: 0, trades: 1, bundles: 0, free: 0 }} userId="u1" onPick={() => {}} />);
    expect(await screen.findByText(enDeclTop5["dt5.home.offers1"])).toBeInTheDocument();
    expect(screen.queryByText(enDeclTop5["dt5.home.trades1"])).toBeNull();
  });

  it("FTU-1185: Your week waits for a real number; four tiles of zeros are not drawn", async () => {
    st.home = { ...quietHome, live_count: 1, live_value_cents: 2000 };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const a = render(<QueryClientProvider client={qc}><SellingWeek /></QueryClientProvider>);
    await waitFor(() => expect(qc.getQueryState(["declutter", "selling-home"])?.status).toBe("success"));
    expect(a.container.querySelector("[data-selling-week]")).toBeNull();
    a.unmount();
    st.home = { ...quietHome, live_count: 1, week: { ...quietHome.week, views: 3 } };
    const b = wrap(<SellingWeek />);
    await waitFor(() => expect(b.container.querySelector("[data-selling-week]")).not.toBeNull());
  });

  it("DEC-353: a failed shop sale read says so with a retry, and only-if-set mode shows a running sale but nothing when none is set", async () => {
    st.saleFails = true;
    const a = wrap(<ShopSaleCard userId="u1" />);
    expect(await screen.findByText(enDeclTop5["dt5.sale.loadFailed"])).toBeInTheDocument();
    a.unmount();
    st.saleFails = false;
    st.sale = null;
    const b = wrap(<ShopSaleCard userId="u1" onlyIfSet />);
    await new Promise((r) => setTimeout(r, 20));
    expect(b.container.querySelector("[data-shop-sale]")).toBeNull();
    b.unmount();
    st.sale = { status: "on", percent_off: 20, starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-10T00:00:00Z" };
    const c = wrap(<ShopSaleCard userId="u1" onlyIfSet />);
    await waitFor(() => expect(c.container.querySelector("[data-shop-sale='on']")).not.toBeNull());
    expect(screen.getByRole("button", { name: enDeclTop5["dt5.sale.end"] })).toBeInTheDocument();
  });

  it("DEC-352: Save waits for the listing's ways, and a Save never drops meetup the listing already offers", async () => {
    st.handoversHang = true;
    const item = { id: "i1", seller_id: "u1", status: "live", title: "Oak rocking chair", description: "Solid.", category: "furniture", condition_stars: 4, delivery_size: "large",
      price_cents: 4000, current_price_cents: 4000, area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-20", live_at: "2026-10-20", porch_ok: true, handovers: ["porch", "meetup"] };
    wrap(<DeclutterEditListing item={item as never} onDone={() => {}} />);
    await screen.findByRole("button", { name: "Remove photo 1" });
    expect(screen.getByRole("button", { name: enListingParts["lp.ed.save"] })).toBeDisabled();
    cleanup();
    st.handoversHang = false;
    st.handovers = null; // an older read that answered null: the item's own ways stand
    wrap(<DeclutterEditListing item={item as never} onDone={() => {}} />);
    await screen.findByRole("button", { name: "Remove photo 1" });
    const save = await screen.findByRole("button", { name: enListingParts["lp.ed.save"] });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL }));
    fireEvent.click(save);
    await waitFor(() => expect(st.edits).toHaveLength(1));
    const sent = (st.edits[0] as [string, { handovers: string[] }])[1].handovers;
    expect(sent).toEqual(expect.arrayContaining(["porch", "meetup"]));
  });

  it("DEC-352: a failed ways read says so with a retry, and Save stays off", async () => {
    st.handoversFail = true;
    const item = { id: "i1", seller_id: "u1", status: "live", title: "Oak rocking chair", description: "Solid.", category: "furniture", condition_stars: 4, delivery_size: "large",
      price_cents: 4000, current_price_cents: 4000, area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-20", live_at: "2026-10-20", porch_ok: true };
    wrap(<DeclutterEditListing item={item as never} onDone={() => {}} />);
    expect(await screen.findByText(enListingParts["lp.ed.waysFailed" as keyof typeof enListingParts])).toBeInTheDocument();
    expect(screen.getByRole("button", { name: enListingParts["lp.ed.save"] })).toBeDisabled();
  });

  it("DEC-349: the Go away sheet warns about sales still to hand over and buyers still paying, with a link to them", async () => {
    st.cart = [
      { line_id: "l1", item_id: "a", my_side: "seller", status: "paid", order_id: "o1", order_status: "paid", handover: "porch" },
      { line_id: "l2", item_id: "b", my_side: "seller", status: "paid", order_id: "o2", order_status: "paid", handover: "meetup" },
      { line_id: "l3", item_id: "c", my_side: "seller", status: "in_cart", order_id: null, order_status: null, handover: "porch" },
    ];
    wrap(<AwayCard userId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: enDeclTop5["dt5.away.go"] }));
    expect(await screen.findByText(enDeclTop5["dt5.away.warnHandoverN"].replace("{n}", "2"))).toBeInTheDocument();
    expect(screen.getByText(enDeclTop5["dt5.away.warnPaying1"])).toBeInTheDocument();
    expect(screen.getByRole("link", { name: enDeclTop5["dt5.away.warnLinkHandover"] })).toHaveAttribute("href", "/declutter?tab=selling&status=sold");
  });

  it("DEC-349: no sales waiting, no warning", async () => {
    const { baseElement } = wrap(<AwayCard userId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: enDeclTop5["dt5.away.go"] }));
    await screen.findByText(enDeclTop5["dt5.away.sheetBody"]);
    expect(baseElement.querySelector("[data-away-sales-warn]")).toBeNull();
  });

  it("DEC-356: the skipped listings are named with their reason", () => {
    const chosen = [{ id: "f", current_price_cents: 0 }, { id: "u", current_price_cents: 150 }, { id: "l", current_price_cents: 1000 }, { id: "ok", current_price_cents: 2000 }];
    const after = new Map([["f", 0], ["u", 150], ["l", 1000], ["ok", 1700]]);
    expect(bulkDiscountSkips(chosen, after)).toEqual([{ id: "f", why: "free" }, { id: "u", why: "under_2" }, { id: "l", why: "at_lowest" }]);
    expect(skipWords(["at_lowest", "at_lowest"])).toEqual([enDeclTop5["dt5.bulk.skipLowestN"].replace("{n}", "2")]);
  });

  it("DEC-356: 'Done: 1 of 3.' says why the rest stayed, and keeps them ticked", async () => {
    st.rpcCount = 1;
    st.after = [{ id: "a", current_price_cents: 1700 }, { id: "b", current_price_cents: 1000 }, { id: "c", current_price_cents: 1000 }];
    const items = ["a", "b", "c"].map((id, n) => ({ id, status: "live", current_price_cents: n === 0 ? 2000 : 1000, title: id }));
    const onKeep = vi.fn();
    const onDone = vi.fn();
    wrap(<BulkBar items={items as never} picked={new Set(["a", "b", "c"])} onDone={onDone} onKeep={onKeep} />);
    fireEvent.click(screen.getByRole("button", { name: enDeclTop5["dt5.bulk.discount"] }));
    fireEvent.click(await screen.findByRole("button", { name: enDeclTop5["dt5.bulk.discountConfirm"] }));
    await waitFor(() => expect(onKeep).toHaveBeenCalledWith(["b", "c"]));
    expect(onDone).not.toHaveBeenCalled();
    expect(vi.mocked(toast)).toHaveBeenCalledWith(`Done: 1 of 3. ${enDeclTop5["dt5.bulk.skipLowestN"].replace("{n}", "2")}`);
  });

  /**
   * DSE-04 review: "Lower prices" again after a lost answer cut every price twice. The same tap sends the prices first shown,
   * even once the list shows the lowered ones, and the server leaves those alone (dse04LowerPricesOnce.pglite.mjs).
   * @mutate src/components/declutter/BulkActions.tsx |       const again = unanswered.current?.key === key; |       const again = false;
   * @mutate src/lib/declutter/sellerTools.ts | changed: again ? chosen.length - skipped.length : changed, | changed,
   */
  it("DSE-04: the same tap after a lost answer sends the first prices and says it is done", async () => {
    const at = (cents: number) => ["a", "b"].map((id) => ({ id, status: "live", current_price_cents: cents, title: id }));
    const onDone = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const bar = (cents: number) => <QueryClientProvider client={qc}><MemoryRouter><BulkBar items={at(cents) as never} picked={new Set(["a", "b"])} onDone={onDone} onKeep={vi.fn()} /></MemoryRouter></QueryClientProvider>;
    const { rerender } = render(bar(2000));
    st.rpcLost = true;
    fireEvent.click(screen.getByRole("button", { name: enDeclTop5["dt5.bulk.discount"] }));
    fireEvent.click(await screen.findByRole("button", { name: enDeclTop5["dt5.bulk.discountConfirm"] }));
    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalled());
    rerender(bar(1700)); // the list was read again: the first tap had gone through
    st.after = [{ id: "a", current_price_cents: 1700 }, { id: "b", current_price_cents: 1700 }];
    const again = await screen.findByRole("button", { name: enDeclTop5["dt5.bulk.discountConfirm"] });
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const sent = { p_item_ids: ["a", "b"], p_seen_cents: [2000, 2000], p_percent_off: 15 };
    expect(st.rpcs).toEqual([["declutter_bulk_discount_once", sent], ["declutter_bulk_discount_once", sent]]);
    expect(vi.mocked(toast)).toHaveBeenLastCalledWith("Done: 2 of 2.");
  });

  it("DEC-349 / DEC-352 / DEC-353 / DEC-356: every new line is in English and Spanish, with no em dash", () => {
    const top5 = ["dt5.sale.loadFailed", "dt5.away.warnHandover1", "dt5.away.warnHandoverN", "dt5.away.warnPaying1", "dt5.away.warnPayingN", "dt5.away.warnLinkHandover", "dt5.away.warnLinkPaying",
      "dt5.bulk.skipFree1", "dt5.bulk.skipFreeN", "dt5.bulk.skipUnder1", "dt5.bulk.skipUnderN", "dt5.bulk.skipLowest1", "dt5.bulk.skipLowestN"] as const;
    for (const k of top5) {
      expect(enDeclTop5[k], k).toBeTruthy();
      expect((esDeclTop5 as Record<string, string>)[k], k).toBeTruthy();
      expect(enDeclTop5[k]).not.toMatch(/—|!/);
    }
    expect(top5.length).toBeGreaterThan(12);
    expect((esListingParts as Record<string, string>)["lp.ed.waysFailed"]).toBeTruthy();
  });
});
