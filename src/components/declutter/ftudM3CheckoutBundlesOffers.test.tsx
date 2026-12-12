/**
 * FTUD-M3 (Declutter first-time-user audit 12-11): checkout, bundles and offers.
 * 79: Pay waits while the bundle discount loads, and offers a retry when it failed.
 * 80: a gift that would leave under $0.50 on the card: Pay shows the full total, never "Pay $0.30".
 * 82: "Ask for these" says the card step and the 24 hours up front.
 * 83: the ask and the seller's Accept say their totals are before the seller's bundle discount.
 * 84: a seller's Accept with no card on the buyer's side leaves "Waiting for Ann S. to add a card" on the request.
 * 136: the offer box help is short; the strike detail sits on the accepted screen.
 * 137: a buyer who accepts goes to the checkout of the line now in the cart.
 * 138: the Wanted Block sheet's job sentence is plain (en and es).
 *
 * @mutate src/components/declutter/useBundleDiscount.ts |   return failed ? "failed" : pending ? "loading" : null; |   return null;
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx |   return split && !split.cardPartTooSmall ? split.onCardCents : payCents; |   return split ? split.onCardCents : payCents;
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | disabled={held \|\| opening \|\| !!tradeFirst \|\| !!discountWait \|\| | disabled={held \|\| opening \|\| !!tradeFirst \|\|
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx |       if (n < 0 && ids?.length !== 0) { rememberBundleWaitsOnCard(r.id); setWaitCard(true); }\n |
 * @mutate src/lib/declutter/bundleRequest.ts |   return percent && percent > 0 && itemCount >= BUNDLE_MIN_ITEMS ? t("dof.bq.beforeDiscount", { pct: percent }) : ""; |   return "";
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |   return line ? `/declutter?tab=buying&checkout=${encodeURIComponent(line.seller_id as string)}` : "/declutter?tab=buying"; |   return "/declutter?tab=buying";
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { BundleRequest } from "@/lib/declutter/bundleRequest";
import { blankComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => ({ rows: [] as BundleRequest[], answerReturns: 3, rule: 10 as number | null }));
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundleRequest")>()),
  fetchBundleRequests: async () => h.rows,
  answerBundle: async () => h.answerReturns,
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundle")>()),
  fetchBundleRule: async () => h.rule,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

import { BundleRequestsSection } from "./DeclutterBundleRequests";
import { bundleDiscountWait } from "./useBundleDiscount";
import { giftSplit, payButtonCents } from "./DeclutterGiftPicker";
import { checkoutLinkAfterAccept } from "./DeclutterOffersSection";
import { bundleBeforeDiscountWords } from "@/lib/declutter/bundleRequest";
import { enOffer } from "@/lib/i18n/enOffer";
import { esOffer } from "@/lib/i18n/esOffer";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

const soon = new Date(Date.now() + 3600_000).toISOString();
const req = (): BundleRequest => ({
  id: "r-ftud84", buyer_id: "b1", seller_id: "s1", status: "open", respond_by: soon, created_at: soon, closed_at: null, buyer_display: "Ann S.",
  items: [
    { item_id: "i1", price_cents: 2000, outcome: null, title: "Lamp" },
    { item_id: "i2", price_cents: 1500, outcome: null, title: "Rug" },
  ],
} as BundleRequest);
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

describe("FTUD-M3 checkout, bundles and offers", () => {
  beforeEach(() => { h.rows = [req()]; h.answerReturns = 3; h.rule = 10; localStorage.clear(); });

  it("FTUD-79: Pay waits while the bundle discount loads, retries when it failed, and only for 2+ paid lines", () => {
    expect(bundleDiscountWait(2, true, false)).toBe("loading");
    expect(bundleDiscountWait(3, false, true)).toBe("failed");
    expect(bundleDiscountWait(2, false, false)).toBeNull();
    expect(bundleDiscountWait(1, true, true)).toBeNull();
    const views = blankComments([readFileSync("src/components/declutter/DeclutterTradeViews.tsx", "utf8"), readFileSync("src/components/declutter/DeclutterPayForSeller.tsx", "utf8")].join("\n"));
    expect(views).toContain("disabled={held || opening || !!tradeFirst || !!discountWait ||");
    expect(views).toContain("discountWait={b.wait} onDiscountRetry={b.readAgain}");
    expect(enDeclBuy["dbuy.co.waitBundle"]).toBe("Checking your bundle discount…");
    expect(esDeclPanels["dbuy.co.waitBundle"]).toBeTruthy();
    expect(esDeclPanels["dbuy.co.bundleRetry"]).toBeTruthy();
  });

  it("FTUD-80: a gift leaving $0.30 on the card: Pay shows the full $25.30, never $0.30", () => {
    const tooSmall = giftSplit(2530, 2500);
    expect(tooSmall.cardPartTooSmall).toBe(true);
    expect(payButtonCents(tooSmall, 2530)).toBe(2530);
    expect(payButtonCents(giftSplit(2530, 1000), 2530)).toBe(1530);
    expect(payButtonCents(null, 2530)).toBe(2530);
  });

  it("FTUD-82: Ask for these names the card step and the 24 hours (en and es)", () => {
    expect(enDeclOffers["dof.ba.startRest"]).toMatch(/saved card/);
    expect(enDeclOffers["dof.ba.startRest"]).toMatch(/24 hours to pay/);
    expect(esDeclOffers["dof.ba.startRest"]).toMatch(/tarjeta guardada/);
    expect(esDeclOffers["dof.ba.startRest"]).toMatch(/24 horas/);
  });

  it("FTUD-83: totals before the seller's bundle discount say so; no discount or one item says nothing", () => {
    expect(bundleBeforeDiscountWords(10, 2)).toBe("Prices before the seller's 10% bundle discount, which comes off at checkout.");
    expect(bundleBeforeDiscountWords(null, 3)).toBe("");
    expect(bundleBeforeDiscountWords(10, 1)).toBe("");
    expect(esDeclOffers["dof.bq.beforeDiscount"]).toContain("{pct}%");
  });

  it("FTUD-83: the seller's Accept sheet says the total is before the bundle discount", async () => {
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept all" }));
    expect(await screen.findByText(/before the seller's 10% bundle discount/)).toBeTruthy();
  });

  it("FTUD-84: Accept with no card on the buyer's side leaves a waiting line naming the buyer, kept after a reload", async () => {
    h.answerReturns = -1;
    const first = wrap(<BundleRequestsSection side="seller" userId="s1" />);
    expect(document.querySelector("[data-bundle-waits-card]")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Accept all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => expect(document.querySelector("[data-bundle-waits-card]")?.textContent).toBe("Waiting for Ann S. to add a card. Answer again once they do."));
    first.unmount();
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    await waitFor(() => expect(document.querySelector("[data-bundle-waits-card]")).not.toBeNull());
  });

  it("FTUD-136: the offer box help is short and leads with the 48 hours; Remove and 3 strikes are on the accepted screen", () => {
    for (const help of [enOffer["offer.help"], esOffer["offer.help"]]) expect(help.split(/\s+/).length).toBeLessThan(30);
    expect(enOffer["offer.help"].startsWith("The seller has 48 hours to answer. Nothing is charged until you pay.")).toBe(true);
    expect(enDeclOffers["dof.yo.checkoutBy"]).toContain("Not ready? Tap Remove in your cart, no strike.");
    expect(esDeclOffers["dof.yo.checkoutBy"]).toContain("Toque Quitar en su carrito, sin penalización");
  });

  it("FTUD-137: a buyer's Accept goes to the checkout of that item's seller", () => {
    const cart = [
      { item_id: "other", my_side: "buyer", status: "in_cart", seller_id: "sX" },
      { item_id: "i9", my_side: "buyer", status: "in_cart", seller_id: "s7" },
    ] as Parameters<typeof checkoutLinkAfterAccept>[0];
    expect(checkoutLinkAfterAccept(cart, "i9")).toBe("/declutter?tab=buying&checkout=s7");
    expect(checkoutLinkAfterAccept([], "i9")).toBe("/declutter?tab=buying");
    const section = blankComments(readFileSync("src/components/declutter/DeclutterOffersSection.tsx", "utf8"));
    expect(section).toMatch(/res === "accepted" && o\.my_side === "buyer"[\s\S]{0,400}navigate\(to\)/);
  });

  it("FTUD-138: the Wanted Block sheet's job sentence is plain (en and es)", () => {
    expect(enDeclSell["dsl.wr.blockBody"]).toContain("If you two share a job, block them from that job's page instead.");
    expect(enDeclSell["dsl.wr.blockBody"]).not.toMatch(/nothing changes|any fee first/);
    expect(esDeclSell["dsl.wr.blockBody"]).not.toMatch(/nada cambia|cualquier cargo/);
  });
});
