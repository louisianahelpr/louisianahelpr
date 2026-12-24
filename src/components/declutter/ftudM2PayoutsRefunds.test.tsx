/**
 * Declutter first-time-user audit 12-11, lane M2 (payouts and problems): FTUD-67 (what Stripe asks for, said before
 * posting and on the payout prompts), FTUD-72 (the porch buyer's "It wasn't put out" waits for the window's end),
 * FTUD-76 (when refund money arrives, said before the request is sent) and FTUD-77 (the team's decision has a next
 * step: a support link with the order in the subject).
 *
 * @mutate src/components/declutter/DeclutterPorchDay.tsx |   if (buyerEnd) return new Date(new Date(buyerEnd).getTime() - 15 * 60_000).toISOString(); |   if (buyerEnd) return booking.slot_start;
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |     return waitLine ? <p | return null; void <p
 * @mutate src/components/declutter/DeclutterProblemSides.tsx | {t("dpr.decidedQuestions")}</Link> | </Link>
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           <p data-refund-when-back="">{t("drf.whenBack")}</p> |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({ problem: null as unknown, row: null as unknown }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchOrderProblem: async () => state.problem,
  fetchMyHandover: async () => state.row,
}));

import { noShowFrom, pickupTimeOver } from "@/components/declutter/DeclutterPorchDay";
import { NoShowButton } from "@/components/declutter/DeclutterNoShowAnswer";
import { DeclutterProblemDecided } from "@/components/declutter/DeclutterProblemSides";
import type { PaidOrder } from "@/components/declutter/paidOrders";
import { enDeclPayout } from "@/lib/i18n/enDeclPayout";
import { esDeclPayout } from "@/lib/i18n/esDeclPayout";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

const ROOT = resolve(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const wrap = (ui: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);

afterEach(() => { cleanup(); vi.useRealTimers(); state.problem = null; state.row = null; });

describe("FTUD-67: what Stripe asks for, before and after the sale", () => {
  it("the sell form says it before posting, and the payout prompts say why and who gets it", () => {
    expect(Object.values(enDeclPayout).filter((v) => v.includes("The law requires this")).length).toBeGreaterThan(1);
    expect(enSellForm["sf.howPaid"]).toContain("Stripe will ask for your name, birthday, address, last 4 of your SSN, your phone and your bank. About 5 minutes, once.");
    expect(esSellForm["sf.howPaid"]).toContain("Seguro Social, su teléfono y su banco");
    for (const k of ["dpo.whatSetupAsks", "dpo.hiredDelivery.body"] as const) {
      expect(enDeclPayout[k]).toContain("The law requires this, and it goes to Stripe, not us.");
      expect(enDeclPayout[k]).toContain("your phone");
      expect(esDeclPayout[k]).toContain("La ley lo exige, y va a Stripe, no a nosotros.");
    }
    expect(enDeclPayout["dpo.hiredDelivery.body"]).not.toContain("one short step");
  });
});

describe("FTUD-72: a porch buyer's It wasn't put out waits for the window to end", () => {
  const booking = { slot_start: "2026-12-12T21:00:00Z", slot_end: "2026-12-12T23:00:00Z", pickup_day: null, porch_until: null };
  const order = { orderId: "o1", side: "buyer", handover: "porch", lines: [{ price_cents: 2000 }] } as unknown as PaidOrder;

  it("noShowFrom and pickupTimeOver use the window's end for the porch buyer", () => {
    expect(noShowFrom(booking, false, true)).toBe("2026-12-12T22:45:00.000Z");
    expect(pickupTimeOver(booking, new Date("2026-12-12T21:20:00Z").getTime(), false, true)).toBe(false);
    expect(pickupTimeOver(booking, new Date("2026-12-12T23:01:00Z").getTime(), false, true)).toBe(true);
    // The seller's porch time and an ordinary booked time are unchanged.
    expect(noShowFrom(booking)).toBe(booking.slot_start);
    expect(noShowFrom({ ...booking, porch_until: "2026-12-12T22:00:00Z" }, true)).toBe("2026-12-12T21:45:00.000Z");
  });

  it("20 minutes in, the card says how long the seller has; after the window, the button shows", async () => {
    state.row = { order_id: "o1", set_out_at: null, no_show_reported_at: null, seller_confirmed_at: null };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T21:20:00Z"));
    const from = noShowFrom(booking, false, true) as string;
    const a = wrap(<NoShowButton order={order} slotStart={from} who="Nikki" porchWindowEnd="2026-12-12T23:00:00Z" />);
    expect((await screen.findByText(/The seller has until/)).textContent).toMatch(/^The seller has until .*5:00\sPM to put it out\.$/);
    expect(screen.queryByRole("button", { name: "It wasn't put out" })).toBeNull();
    a.unmount();
    vi.setSystemTime(new Date("2026-12-12T23:01:00Z"));
    wrap(<NoShowButton order={order} slotStart={from} who="Nikki" porchWindowEnd="2026-12-12T23:00:00Z" />);
    expect(screen.getByRole("button", { name: "It wasn't put out" })).toBeTruthy();
    expect(document.querySelector("[data-porch-window-wait]")).toBeNull();
  });

  it("the wait line is in English and Spanish", () => {
    expect(enDeclBuy["dns.porchSellerUntil"]).toBe("The seller has until {when} to put it out.");
    expect(esDeclPanels["dns.porchSellerUntil"]).toContain("{when}");
  });
});

describe("FTUD-76: when the refund money arrives", () => {
  it("is said on the refund request, in both languages", () => {
    expect(enDeclRefund["drf.whenBack"]).toBe("Card refunds show in 5-10 business days. Gift card money comes back at once.");
    expect(esDeclRefund["drf.whenBack"]).toContain("5 a 10 días hábiles");
    expect(code("src/components/declutter/DeclutterRefundRequest.tsx")).toMatch(/data-refund-ask-facts=""[\s\S]{0,900}data-refund-when-back="">\{t\("drf\.whenBack"\)\}/);
  });
});

describe("FTUD-77: the team's decision has a next step", () => {
  it("a decided problem links to support with the order in the subject", async () => {
    state.problem = { id: "p1", reporter_side: "buyer", reason: "damaged", note: "", photo_paths: [], status: "decided", created_at: "2026-12-10T00:00:00Z", decision: "pay_seller" };
    wrap(<DeclutterProblemDecided orderId="abcdef12-3456" side="buyer" />);
    const link = await screen.findByRole("link", { name: "Questions about this? Write to us" });
    expect(link.getAttribute("href")).toBe(`/support?topic=message&subject=${encodeURIComponent("Question about order ABCDEF12")}`);
    expect(esDeclSell["dpr.decidedQuestions"]).toBeTruthy();
    expect(enDeclSell["dpr.decidedSubject"]).toBe("Question about order {ref}");
  });
});
