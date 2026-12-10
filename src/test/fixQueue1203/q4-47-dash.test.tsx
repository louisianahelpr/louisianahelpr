/**
 * Fix queue 1203, Q4-47 (Selling tab layout): SellingDash with every child section stubbed, so only its own gating is
 * under test.
 *
 * FTU-0844 / FTU-1697: a seller who has never listed sees no "Let a friend sell for you" / "Deliver for pay" promos and
 * no empty "Nothing sold yet" card (the chips were already gated by FTU-1205, which also covers DEC-363).
 * FTU-1185 / FTU-1774: one listing in, the empty "No offers yet" and "Nothing sold yet" cards leave the whole tab, and
 * the tools fold behind one "Seller tools" row until 3 listings or a first sale (opened by itself while away is on or a
 * sale is set). DEC-353: the shop sale card shows with nothing priced live, in its only-if-set mode.
 *
 * @mutate src/components/declutter/DeclutterMineViews.tsx |   const toolsFolded = hasListings && listed < TOOLS_OPEN_AT && !anySale; |   const toolsFolded = false;
 * @mutate src/components/declutter/DeclutterMineViews.tsx |           {hasListings && showTools && promos} |           {promos}
 * @mutate src/components/declutter/DeclutterMineViews.tsx | quietWhenEmpty={only === null} /> | />
 * @mutate src/components/declutter/DeclutterMineViews.tsx | quietWhenEmpty={!pricedLive \|\| only === null} /> | quietWhenEmpty={!pricedLive} />
 * @mutate src/components/declutter/DeclutterMineViews.tsx | <ShopSaleCard userId={userId} onlyIfSet={!pricedLive} /> | {pricedLive && <ShopSaleCard userId={userId} />}
 * @mutate src/components/declutter/DeclutterMineViews.tsx |   const showTools = !toolsFolded \|\| toolsOpen \|\| !!awayOn.data \|\| !!saleSet.data; |   const showTools = !toolsFolded \|\| toolsOpen;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const st = vi.hoisted(() => ({
  mine: [] as Record<string, unknown>[],
  away: null as null | { back_on: string },
  sale: null as null | Record<string, unknown>,
  handOver: 0 as number | null,
  paid: [] as Record<string, unknown>[],
  offers: [] as Record<string, unknown>[],
}));

vi.mock("@/components/declutter/myItemsQuery", async (importOriginal) => ({
  // Q4-65 FTU-1189: SellingDash reads the real PAST_LISTING set (taken-down rows go to Selling history).
  PAST_LISTING: (await importOriginal<typeof import("@/components/declutter/myItemsQuery")>()).PAST_LISTING,
  isListingsRow: (i: { status: string }) => !["withdrawn", "sold_elsewhere", "sold"].includes(i.status),
  myItemsQuery: (userId: string) => ({ queryKey: ["declutter", "mine", userId], queryFn: async () => st.mine }),
}));
vi.mock("@/lib/declutter/api", () => ({ fetchMyAway: async () => st.away, fetchMyShopSale: async () => st.sale }));
vi.mock("@/components/declutter/DeclutterOffersSection", () => ({
  OffersSection: ({ quietWhenEmpty }: { quietWhenEmpty?: boolean }) => (quietWhenEmpty && st.offers.length === 0 ? null : <section aria-label="Offers on your items">{st.offers.length === 0 ? "No offers yet" : "an offer"}</section>),
}));
vi.mock("@/components/declutter/DeclutterTabParts", () => ({
  PaidOrders: ({ quietWhenEmpty }: { quietWhenEmpty?: boolean }) => (quietWhenEmpty && st.paid.length === 0 ? null : <section aria-label="Sold: pickup and payout">{st.paid.length === 0 ? "Nothing sold yet" : "a sale"}</section>),
}));
vi.mock("@/components/declutter/DeclutterSalesWaiting", () => ({ SalesWaiting: () => null, useWaitingChipLabel: () => "To be paid" }));
vi.mock("@/components/declutter/DeclutterTakenDown", () => ({ TakenDownSection: () => null }));
vi.mock("@/components/declutter/DeclutterEndedSales", () => ({ useEndedSales: () => [] }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/components/declutter/SellerQuestionsToAnswer", () => ({ QuestionsToAnswer: () => null, useUnansweredQuestions: () => ({ count: 0 }) }));
vi.mock("@/components/declutter/DeclutterTradesPrompt", () => ({ DeclutterTradesPrompt: () => <div data-trades-prompt="" /> }));
vi.mock("@/components/declutter/FreeAsksToPick", () => ({ FreeAsksToPick: () => null, useFreeAsksToPick: () => [] }));
vi.mock("@/components/declutter/useSellerReportsToAnswer", () => ({ useSellerReportsToAnswer: () => new Set<string>() }));
vi.mock("@/components/declutter/DeclutterBundleRequests", () => ({ BundleRequestsSection: () => null, useBundleAsksToAnswer: () => 0 }));
vi.mock("@/components/declutter/DeclutterTradeOffers", () => ({ TradeOffersSection: () => null, useTradeOffersToAnswer: () => 0 }));
vi.mock("@/components/declutter/SellingHome", () => ({ SellingTodo: () => null, SellingWeek: () => null, useSellingTopSettled: () => true }));
vi.mock("@/components/declutter/useSalesToHandOver", () => ({ useSalesToHandOver: () => st.handOver }));
vi.mock("@/components/declutter/ShopSaleCard", () => ({ ShopSaleCard: ({ onlyIfSet }: { onlyIfSet?: boolean }) => <div data-shop-sale-card={onlyIfSet ? "only-if-set" : "always"} /> }));
vi.mock("@/components/declutter/AwayMode", () => ({ AwayCard: () => <div data-away-card="" /> }));

import { SellingDash } from "@/components/declutter/DeclutterMineViews";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

const DAY = 86_400_000;
const item = (id: string, extra: Record<string, unknown> = {}) => ({ id, status: "live", current_price_cents: 2000, created_at: new Date(Date.now() - DAY).toISOString(), ...extra });

function draw(todo: Record<string, number> | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={["/declutter?tab=selling"]}>
      <SellingDash todo={todo as never} userId="u1" listings={<section aria-label="Your listings" />}
        promos={<><div data-manager-setup="" /><div data-deliver-entry="" /></>} settings={<a href="/declutter/settings">Declutter settings</a>} />
    </MemoryRouter></QueryClientProvider>,
  );
}

beforeEach(() => {
  st.mine = []; st.away = null; st.sale = null; st.handOver = 0; st.paid = []; st.offers = [];
});
afterEach(cleanup);

describe("Q4-47 Selling tab layout", () => {
  it("FTU-0844 / FTU-1697 / DEC-363: a seller who has never listed gets the lists and settings, not filters, promos or an empty Sold card", async () => {
    const { container } = draw();
    await screen.findByRole("region", { name: "Your listings" });
    expect(container.querySelector("[data-status-chips]")).toBeNull();
    expect(container.querySelector("[data-manager-setup]")).toBeNull();
    expect(container.querySelector("[data-deliver-entry]")).toBeNull();
    expect(screen.queryByText("Nothing sold yet")).toBeNull();
    expect(screen.getByRole("link", { name: "Declutter settings" })).toBeInTheDocument();
  });

  it("FTU-1185 / FTU-1774: one listing in, no empty offers or sold cards on the whole tab, and the tools sit behind one Seller tools row", async () => {
    st.mine = [item("i1")];
    const { container } = draw();
    const toggle = await screen.findByRole("button", { name: /Seller tools/ });
    expect(screen.queryByText("No offers yet")).toBeNull();
    expect(screen.queryByText("Nothing sold yet")).toBeNull();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    for (const sel of ["[data-shop-tools]", "[data-trades-prompt]", "[data-manager-setup]", "[data-deliver-entry]"]) expect(container.querySelector(sel), sel).toBeNull();
    // Settings stay one tap away.
    expect(screen.getByRole("link", { name: "Declutter settings" })).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    for (const sel of ["[data-shop-tools]", "[data-trades-prompt]", "[data-manager-setup]", "[data-deliver-entry]"]) expect(container.querySelector(sel), sel).not.toBeNull();
  });

  it("FTU-1185 / FTU-1774: the To answer and To hand over chips still say they are empty", async () => {
    st.mine = [item("i1")];
    draw({ sellerOffers: 0, salesOpen: 0, salesAwaitingPayment: 0, salesDelivering: 0 });
    fireEvent.click(await screen.findByRole("button", { name: /^To answer/ }));
    expect(await screen.findByText(enDeclutter["decl.mv.nothingToAnswer"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^To hand over/ }));
    expect(await screen.findByText("Nothing sold yet")).toBeInTheDocument();
  });

  it("FTU-1774: 3 listings, or a first sale, and the tools are open as before (no fold row)", async () => {
    st.mine = [item("i1"), item("i2"), item("i3")];
    const a = draw();
    await screen.findByRole("region", { name: "Your listings" });
    expect(screen.queryByRole("button", { name: /Seller tools/ })).toBeNull();
    expect(a.container.querySelector("[data-shop-tools]")).not.toBeNull();
    expect(a.container.querySelector("[data-manager-setup]")).not.toBeNull();
    a.unmount();
    st.mine = [item("i1"), item("s1", { status: "sold" })];
    const b = draw();
    await screen.findByRole("region", { name: "Your listings" });
    expect(screen.queryByRole("button", { name: /Seller tools/ })).toBeNull();
    expect(b.container.querySelector("[data-shop-tools]")).not.toBeNull();
  });

  it("FTU-1774 / DEC-353: the fold opens by itself while away mode is on or a shop sale is set, so neither is hidden", async () => {
    st.mine = [item("i1", { status: "paused" })];
    st.away = { back_on: "2026-12-20" };
    const a = draw();
    await a.findByRole("button", { name: /Seller tools/ });
    await vi.waitFor(() => expect(screen.getByRole("button", { name: /Seller tools/ })).toHaveAttribute("aria-expanded", "true"));
    expect(a.container.querySelector("[data-away-card]")).not.toBeNull();
    a.unmount();
    st.away = null;
    st.sale = { status: "on", percent_off: 20 };
    const b = draw();
    await vi.waitFor(() => expect(screen.getByRole("button", { name: /Seller tools/ })).toHaveAttribute("aria-expanded", "true"));
    expect(b.container.querySelector("[data-shop-sale-card]")).not.toBeNull();
  });

  it("DEC-353: with nothing priced live (all paused by away mode) the shop sale card is still drawn, in its only-if-set mode", async () => {
    st.mine = [item("i1", { status: "paused" }), item("i2", { status: "paused" }), item("i3", { status: "paused" })];
    const { container } = draw();
    await screen.findByRole("region", { name: "Your listings" });
    expect(container.querySelector("[data-shop-sale-card]")?.getAttribute("data-shop-sale-card")).toBe("only-if-set");
  });

  it("FTU-1185 / FTU-1774: the Seller tools words are in English and Spanish", () => {
    expect(enDeclutter["decl.mv.sellerTools"]).toBe("Seller tools");
    expect(esDeclutter["decl.mv.sellerTools"]).toBeTruthy();
    expect(esDeclutter["decl.mv.sellerToolsSub"]).toBeTruthy();
    for (const s of [enDeclutter["decl.mv.sellerTools"], enDeclutter["decl.mv.sellerToolsSub"]]) expect(s).not.toMatch(/—|!/);
  });
});
