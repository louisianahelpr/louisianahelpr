/**
 * Fix queue 12-03, packet Q5-12 (Declutter offers): DEC-101, DEC-105, DEC-107, DEC-113, DEC-121 + FTU-1779, DEC-453.
 * FTU-0875 (the offer notices' words) is a restatement of five large SQL functions: skipped, too big.
 * The server half of DEC-101 is proved by src/test/pglite/q512MyOffersAcceptsOffers.pglite.mjs (4 PASS; 3 FAIL with
 * NEW_MIGRATION=skip).
 *
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | {!(o.my_side === "buyer" && o.accepts_offers === false) && ( | {true && (
 * @mutate src/lib/declutter/tabs.ts |   if (o.status !== "open") return false; | if (o.status !== "open") return false; return true;
 * @mutate src/lib/declutter/offerAcceptedOutcome.ts |   if (mine.some((l) => l.status === "paid")) return "paid"; |   if (mine.some((l) => l.status === "paid")) return null;
 * @mutate src/lib/declutter/offerAcceptedOutcome.ts |   if (mine.length > 0 && mine.every((l) => l.status === "removed")) return "letGo"; |   if (false) return "letGo";
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | {bundlePct ? t("dof.keepBundle", { n: bundlePct }) : t("dof.keepB")} | {t("dof.keepB")}
 * @mutate src/lib/i18n/enOfferCards.ts | It's safer to close it once you've paid. | Closing your Wanted post stops new matches and replies.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({ offers: [] as unknown[], cart: [] as unknown[], trades: [] as unknown[], rule: null as number | null }));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "me" }, isReady: true }) }));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => state.rule }));
vi.mock("@/components/declutter/useMyTrades", () => ({ useMyTrades: () => ({ data: state.trades }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyOffers: async () => state.offers,
  fetchMyLastOfferCents: async () => null,
  fetchMyCart: async () => state.cart,
  fetchItemHandovers: async () => [],
  respondOffer: async () => "countered",
}));
vi.mock("@/components/declutter/BuyerTotal", () => ({ BuyerTotal: () => null }));

import { OffersSection } from "@/components/declutter/DeclutterOffersSection";
import { useTradeOffersToAnswer } from "@/components/declutter/DeclutterTradeOffers";
import { declutterTodo, offerLive } from "@/lib/declutter/tabs";
import type { MyOffer } from "@/lib/declutter/api";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { esOfferCards } from "@/lib/i18n/esOfferCards";

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const offer = (over: Partial<MyOffer>): MyOffer => ({
  offer_id: "o1", item_id: "i1", item_title: "Oak rocking chair", my_side: "buyer", amount_cents: 2200, awaiting: "buyer",
  status: "open", respond_by: hours(40), counter_count: 1, current_price_cents: 3000, floor_price_cents: null, updated_at: "2026-12-10",
  ...over,
}) as MyOffer;
const line = (status: string) => ({ line_id: "l1", item_id: "i1", item_title: "Oak rocking chair", my_side: "buyer", seller_id: "s1", price_cents: 2200, status, checkout_by: hours(10), order_id: null, order_status: null, handover: null });
function show(side: "buyer" | "seller") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><OffersSection side={side} /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => { cleanup(); state.offers = []; state.cart = []; state.trades = []; state.rule = null; });

describe("Q5-12", () => {
  it("DEC-101: the buyer's card has no 'Answer with a price' when the seller turned offers off", async () => {
    state.offers = [offer({ accepts_offers: false })];
    show("buyer");
    await screen.findByRole("button", { name: "Accept" });
    expect(screen.queryByRole("button", { name: "Answer with a price" })).toBeNull();
  });

  it("DEC-101: with offers on (or the column absent) the button stays", async () => {
    state.offers = [offer({ accepts_offers: true })];
    show("buyer");
    expect(await screen.findByRole("button", { name: "Answer with a price" })).toBeTruthy();
    cleanup();
    state.offers = [offer({})];
    show("buyer");
    expect(await screen.findByRole("button", { name: "Answer with a price" })).toBeTruthy();
  });

  it("DEC-101: the migration and the type carry accepts_offers", () => {
    const sql = readFileSync(resolve(__dirname, "../../../supabase/migrations/20261211120000_q5_12_my_offers_carry_accepts_offers.sql"), "utf8");
    expect(sql).toContain("accepts_offers boolean)");
    expect(sql).toContain("i.accepts_offers");
    expect(readFileSync(resolve(__dirname, "../../integrations/supabase/types.ts"), "utf8")).toMatch(/declutter_my_offers: \{\s+Args: never\s+Returns: \{\s+accepts_offers: boolean/);
  });

  it("DEC-105: an open offer past its answer-by time has no Accept, no to-answer count, and reads 'Expired' (FTUD-243)", async () => {
    state.offers = [offer({ respond_by: hours(-1) })];
    show("buyer");
    await screen.findByText("Oak rocking chair", {}, { timeout: 3000 }).catch(() => null);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /closed offer/ }));
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(document.querySelector("h2")?.textContent ?? "").not.toMatch(/to answer/);
  });

  it("DEC-105: offerLive, the tab to-do count and the trade count agree on the deadline", () => {
    expect(offerLive({ status: "open", respond_by: hours(1) })).toBe(true);
    expect(offerLive({ status: "open", respond_by: hours(-1) })).toBe(false);
    const todo = declutterTodo([], [offer({ respond_by: hours(-1) }), offer({ offer_id: "o2", respond_by: hours(2) }), offer({ offer_id: "o3", my_side: "seller", awaiting: "seller", respond_by: hours(-2) })]);
    expect(todo.buyerOffers).toBe(1);
    expect(todo.sellerOffers).toBe(0);
    state.trades = [{ status: "open", respond_by: hours(-1) }, { status: "open", respond_by: hours(3) }];
    let n = -1;
    const Probe = () => { n = useTradeOffersToAnswer("u1"); return null; };
    render(<Probe />);
    expect(n).toBe(1);
  });

  it("DEC-107: the seller's keep line says 'or less' with their bundle discount when they have one", async () => {
    state.rule = 15;
    state.offers = [offer({ my_side: "seller", awaiting: "seller", amount_cents: 600, current_price_cents: 1000 })];
    show("seller");
    await waitFor(() => expect(document.querySelector("[data-offer-note]")?.textContent).toContain("15% bundle discount"));
    expect(document.querySelector("[data-offer-note]")?.textContent).toContain("or less if they also buy more from you");
  });

  it("DEC-107: with no bundle rule the keep line is as before", async () => {
    state.offers = [offer({ my_side: "seller", awaiting: "seller", amount_cents: 600, current_price_cents: 1000 })];
    show("seller");
    await waitFor(() => expect(document.querySelector("[data-offer-note]")?.textContent).toBe("If you accept and the buyer pays, you keep the whole $6."));
  });

  it("DEC-113: a paid accepted offer folds out of Buying's open list; one still in the cart stays", async () => {
    state.offers = [offer({ status: "accepted", offer_id: "paid", item_id: "i1" }), offer({ status: "accepted", offer_id: "wait", item_id: "i2", item_title: "Blue mug" })];
    state.cart = [line("paid"), { ...line("in_cart"), line_id: "l2", item_id: "i2" }];
    show("buyer");
    await screen.findByText("Blue mug");
    await waitFor(() => expect(document.querySelector("[data-closed-offers-toggle]")).not.toBeNull());
    expect(screen.queryByText("Oak rocking chair")).toBeNull();
  });

  it("DEC-121: an accepted offer the buyer removed from the cart says 'You let it go', not 'Accepted'", async () => {
    state.offers = [offer({ status: "accepted" })];
    state.cart = [line("removed")];
    show("buyer");
    fireEvent.click(await screen.findByRole("button", { name: /closed offer/ }));
    expect(await screen.findByText("You let it go. Nothing charged.")).toBeTruthy();
    expect(screen.queryByText("Accepted")).toBeNull();
  });

  it("FTU-1779: a seller who took the item down reads that on both sides, never 'Accepted'", async () => {
    state.offers = [offer({ status: "accepted", my_side: "seller" })];
    state.cart = [{ ...line("cancelled_by_seller"), my_side: "seller" }];
    show("seller");
    fireEvent.click(await screen.findByRole("button", { name: /closed offer/ }));
    expect(await screen.findByText("You took it down. Nothing charged.")).toBeTruthy();
    cleanup();
    state.offers = [offer({ status: "accepted" })];
    state.cart = [line("cancelled_by_seller")];
    show("buyer");
    fireEvent.click(await screen.findByRole("button", { name: /closed offer/ }));
    expect(await screen.findByText("Seller took it down. Nothing charged.")).toBeTruthy();
  });

  it("DEC-453: the close-Wanted ask no longer says closing is what the Wanted card avoids; both languages, same {vars}", () => {
    expect(enOfferCards["dof.cwBody"]).toContain("safer to close it once you've paid");
    expect(esOfferCards["dof.cwBody"]).toContain("más seguro cerrarla cuando haya pagado");
    for (const k of ["dof.cwBody", "dof.keepBundle", "dof.st.letGo.buyer", "dof.st.tookDown.seller"] as const) {
      expect([...esOfferCards[k].matchAll(/\{\w+\}/g)].map((m) => m[0]).sort()).toEqual([...enOfferCards[k].matchAll(/\{\w+\}/g)].map((m) => m[0]).sort());
    }
    const words = Object.values({ ...enDeclOffers, ...enOfferCards });
    expect(words.length).toBeGreaterThan(200);
    expect(words.join(" ")).not.toMatch(/—/);
  });
});
