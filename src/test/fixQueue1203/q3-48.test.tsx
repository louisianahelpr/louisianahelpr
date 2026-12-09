/**
 * Fix queue 12-03 Q3-48 (Declutter buying): FTU-1145, FTU-1151 (+FTU-0783), FTU-1152 (+FTU-0828), FTU-1149
 * (+FTU-1078). FTU-1566 (retake the App Store screenshots) is not code and is skipped in the report.
 *
 * @mutate src/components/declutter/BuyingOrders.tsx | if (v.facts.problem \|\| v.noShow \|\| v.facts.sellerConfirmed) out.add(id); | if (v.facts.problem \|\| v.noShow) out.add(id);
 * @mutate src/components/declutter/BuyingOrders.tsx | ((view.facts.rebook && orderStepAt(view.facts) === 0) \|\| view.facts.sellerConfirmed) | (view.facts.rebook && orderStepAt(view.facts) === 0)
 * @mutate src/components/declutter/BoughtWhatNext.tsx | primary={{ label: t("dbuy.wn.seeOrder"), acknowledge: true }} | primary={{ label: "Got it", acknowledge: true }}
 * @mutate src/components/declutter/BoughtWhatNext.tsx | { key: "got", label: t("dbuy.wn.gotLabel"), detail: t("dbuy.wn.gotDetail"), state: "later" }, | { key: "got", label: "You confirm you got it", detail: "Then the seller is paid", state: "later" },
 * @mutate src/components/declutter/BoughtWhatNext.tsx |       return withAddress(booked\n        ? [go("dbuy.wn.porchGo" |       return (booked\n        ? [go("dbuy.wn.porchGo"
 * @mutate supabase/migrations/20261207235812_declutter_porch_paid_wait_for_out.sql | '. We''ll tell you when it''s out. Don''t go before then.' | ' · porch.'
 * @mutate supabase/functions/_shared/noticeEs.ts | Recogida en el porche el {win}. Le avisaremos | Recogida en el porche el {win}. Le diremos
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx | <Link to="/declutter" data-buying-empty-browse=""> | <Link to="/declutter/none" data-buying-empty-browse="">
 * Backend proof for the migration: src/test/pglite/q348PorchPaidWaitForOut.pglite.mjs (RED with NEW_MIGRATION=skip).
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enBoughtWhatNext } from "@/lib/i18n/enBoughtWhatNext";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import type { CartLine } from "@/lib/declutter/api";

vi.mock("@/lib/declutter/funnel", () => ({ trackFunnel: () => {} }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
let cart: Partial<CartLine>[] = [];
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<object>()), fetchMyCart: async () => cart }));
let bookings: { order_id: string; slot_start: string | null }[] = [];
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<object>()), fetchMyBookings: async () => bookings }));
vi.mock("@/lib/declutter/paidCents", () => ({ fetchMyPaidCents: async (ids: string[]) => new Map(ids.map((id) => [id, 3745])) }));

import { BuyerOrderHead, buyerNextAction, buyerNextStep, buyerOrderFacts, pickupDayHeld, type BuyerOrderView } from "@/components/declutter/BuyingOrders";
import { orderBucket } from "@/components/declutter/OrderSteps";
import { BoughtWhatNext, buyerSteps } from "@/components/declutter/BoughtWhatNext";

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const DEFS = effectiveDefs(join(process.cwd(), "supabase/migrations"));
const fn = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const SLOT = "2026-12-08T15:00:00Z";

describe("Q3-48", () => {
  it("FTU-1145: after the seller says it changed hands, the card asks for I got it, offers I didn't get it, and drops I'm on my way", () => {
    const facts = buyerOrderFacts({ handover: "pickup_home", status: "paid", lines: [{ price_cents: 2000, source: null }] },
      { slotStart: SLOT, handover: { set_out_at: null, picked_up_at: "2026-12-08T15:20:00Z", confirmed_at: null, seller_confirmed_at: "2026-12-08T15:20:00Z" } },
      Date.parse("2026-12-08T09:00:00Z"));
    // The seller's photo is not the buyer having it.
    expect(facts.pickedUp).toBe(false);
    expect(facts.sellerConfirmed).toBe(true);
    const view: BuyerOrderView = { orderId: "o1", facts, bucket: orderBucket(facts), action: buyerNextAction(facts), next: buyerNextStep(facts, null), money: null };
    expect(view.action).toBe("I got it");
    // The pickup-day card ("I'm on my way") leaves it out.
    expect(pickupDayHeld(new Map([["o1", view]])).has("o1")).toBe(true);
    const onWasThere = vi.fn();
    const r = render(<BuyerOrderHead view={view} open={false} onOpen={() => {}} onClose={() => {}} onWasThere={onWasThere} />);
    expect(screen.getByRole("button", { name: "I got it" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I didn't get it" }));
    expect(onWasThere).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "I was there" })).toBeNull();
    r.unmount();
    // Before the seller's tap: no "I didn't get it", and the pickup-day card still shows it.
    const before = buyerOrderFacts({ handover: "pickup_home", status: "paid", lines: [{ price_cents: 2000, source: null }] },
      { slotStart: SLOT, handover: { set_out_at: null, picked_up_at: null, confirmed_at: null, seller_confirmed_at: null } }, Date.parse("2026-12-08T09:00:00Z"));
    const v2: BuyerOrderView = { orderId: "o2", facts: before, bucket: orderBucket(before), action: buyerNextAction(before), next: buyerNextStep(before, null), money: null };
    expect(pickupDayHeld(new Map([["o2", v2]])).has("o2")).toBe(false);
    const r2 = render(<BuyerOrderHead view={v2} open={false} onOpen={() => {}} onClose={() => {}} onWasThere={onWasThere} />);
    expect(screen.queryByRole("button", { name: "I didn't get it" })).toBeNull();
    r2.unmount();
    expect(esDeclPanels["dbuy.nx.notGot"]).toBe("No lo recibí");
  });

  it("FTU-1151 FTU-0783: the What next sheet says See my order, the 24 hours to check it, and where the address is", async () => {
    cart = [{ my_side: "buyer", status: "paid", order_status: "paid", order_id: "o1", item_title: "Lamp", total_cents: 3745, handover: "porch" }];
    bookings = [{ order_id: "o1", slot_start: SLOT }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/declutter?paid=1&tab=buying"]}><BoughtWhatNext /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByRole("heading", { name: "You bought Lamp" })).toBeTruthy();
    await screen.findByText("$37.45");
    const text = screen.getByTestId("what-next-sheet").textContent ?? "";
    expect(text).toContain("You paid $37.45. Your order is in Buying.");
    expect(text).toContain("You tap I got it");
    expect(text).toContain("You have 24 hours to check it. Then the seller is paid.");
    expect(text).toContain("The address is on your order in Buying.");
    expect(text).not.toContain("You confirm you got it");
    expect(screen.getByRole("button", { name: "See my order" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Got it" })).toBeNull();
    // The address line only where there is an address to go to (door and porch), never a delivery, ship or meetup.
    for (const h of ["porch", "pickup_home"] as const) for (const booked of [true, false]) {
      expect(buyerSteps(h, booked)[0].detail, `${h} ${booked}`).toContain(enBoughtWhatNext["dbuy.wn.address"]);
    }
    for (const h of ["delivery", "ship", "meetup", "seller_delivery"] as const) {
      expect(buyerSteps(h, true).some((s) => String(s.detail).includes(enBoughtWhatNext["dbuy.wn.address"])), h).toBe(false);
    }
    // Every word has a Spanish twin, and none is left as English. The sheet's own dictionary (land #5196, Q178).
    const keys = Object.keys(enBoughtWhatNext).filter((k) => k.startsWith("dbuy.wn.")) as (keyof typeof enBoughtWhatNext)[];
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) expect(esDeclPanels[k], k).toBeTruthy();
    expect(esDeclPanels["dbuy.wn.seeOrder"]).toBe("Ver mi pedido");
    expect(code("src/components/declutter/BoughtWhatNext.tsx")).not.toMatch(/"(?:Got it|You confirm you got it|The seller is paid once you have it\.)"/);
  });

  it("FTU-1152 FTU-0828: a porch buyer's paid notice and card both say to wait until it's out", () => {
    const step = fn("declutter_paid_next_step");
    expect(step).toContain("WHEN 'porch' THEN 'Porch pickup ' || public.declutter_pickup_when(o.id) || '. We''ll tell you when it''s out. Don''t go before then.'");
    expect(step).not.toContain("' · porch.'");
    expect(noticeInSpanish("You paid $37.45 for \"Lamp\". Porch pickup Sat 12/5, 3–5 PM. We'll tell you when it's out. Don't go before then."))
      .toBe("Pagó $37.45 por \"Lamp\". Recogida en el porche el sáb 12/5, 3–5 PM. Le avisaremos cuando esté afuera. No vaya antes.");
    // The card's own line (dbuy.nx.porchChosen) already says it.
    expect(enDeclBuy["dbuy.nx.porchChosen"]).toContain("Wait for the porch photo before you go.");
  });

  it("FTU-1149 FTU-1078: an empty Buying tab says how buying works and has a Browse button", () => {
    const src = code("src/components/declutter/DeclutterBuyingViews.tsx");
    expect(src).toContain('<DeclutterEmptyCard icon={ShoppingBag} title={t("decl.mv.noneBought")} data-buying-empty=""');
    expect(src).toContain('<Link to="/declutter" data-buying-empty-browse="">{t("decl.mv.findBrowse")}</Link>');
    expect(src).toContain('{t("decl.mv.noneBoughtHow")}');
    expect(src).not.toContain("DeclutterNotice");
    expect(enDeclutter["decl.mv.noneBoughtHow"]).toBe("Buy from neighbors near you. You pay in the app, then pick it up or have it brought to you. The seller is paid after the handover.");
    // FTU-1149: the seller can be paid ~48 h after their own handover tap, so never promise money is held until the buyer has it.
    expect(enDeclutter["decl.mv.noneBoughtHow"]).not.toMatch(/hold the money|until you get it/i);
    expect(esDeclutter["decl.mv.noneBoughtHow"]).toBe("Compre a vecinos cerca de usted. Paga en la app y luego lo recoge o se lo llevan. Al vendedor se le paga después de la entrega.");
    expect(esDeclutter["decl.mv.noneBoughtHow"]).not.toMatch(/guardamos el dinero|hasta que lo reciba/i);
    expect(esDeclutter["decl.mv.noneBoughtHow"]).toBeTruthy();
    expect(esDeclutter["decl.mv.noneBoughtHow"]).not.toBe(enDeclutter["decl.mv.noneBoughtHow"]);
  });
});
