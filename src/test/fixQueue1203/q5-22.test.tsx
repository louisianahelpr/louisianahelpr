/**
 * Fix queue 12-03, packet Q5-22: Declutter refunds and returns polish.
 *
 * @mutate src/lib/i18n/enDeclRefund.ts | "drf.tapBy": "Tap it by {when}, or we decide.", | "drf.tapBy": "Tap it by {when}, or Louisiana Helpr decides. Your payout waits until then.",
 * @mutate src/lib/i18n/enDeclRefund.ts | "drf.cancelReq": "Take back my request", | "drf.cancelReq": "Cancel my refund request",
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | r.report_until ? t("drf.youSaidNoUntil" | false ? t("drf.youSaidNoUntil"
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | offerCents >= itemsCents) return | offerCents > itemsCents * 9) return
 * @mutate src/components/declutter/DeclutterRefundReturn.tsx | return local < w.min \|\| local > w.max; | return false;
 * @mutate src/components/jobs/GetHelpNow.tsx | {t("dpr.sendFirst")} | {""}
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";

const state = vi.hoisted(() => ({ view: null as unknown }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/confirmSpot", () => ({ UNCONFIRMED_SPOTS_KEY: ["x"], fetchUnconfirmedSpots: async () => [], confirmPickupSpot: async () => undefined }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, confirmed_by: "auto", picked_up_at: null }),
  handoverPhotoUrl: async () => "https://unit-test.invalid/x",
  uploadProblemPhoto: async () => "x",
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/refundRequests")>()), fetchRefundRequestView: async () => state.view }));

import { DeclutterRefundPanel, sendAnswerWhy } from "@/components/declutter/DeclutterRefundRequest";
import { collectOutOfRange, collectWindow, returnPickArgs } from "@/components/declutter/DeclutterRefundReturn";
import { SafetyHelp } from "@/components/jobs/GetHelpNow";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const BASE: RefundRequestView = {
  order_id: "o1", side: "seller", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z",
  can_ask: false, can_report: false, items_cents: 4000, full_refund_cents: 4120, delivery_kept_cents: 0, request: null,
};
const REQ = {
  id: "r1", status: "open" as const, reason: "damaged" as const, note: "Cracked.", answer_by: "2026-10-24T18:00:00Z",
  offer_cents: null, offer_answer_by: null, declined_at: null, return_by: null, returned_at: null, report_until: null, refund_cents: null, refund_status: null,
  created_at: "2026-10-23T18:00:00Z",
};
const show = (view: RefundRequestView) => {
  state.view = view;
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeclutterRefundPanel orderId="o1" who="Nikki" /></QueryClientProvider>);
};

describe("Q5-22", () => {
  it("DEC-265: the seller's return line says 'or we decide' and no longer says the payout waits", async () => {
    show({ ...BASE, request: { ...REQ, status: "returning", return_way: "drop_off", return_by: "2026-10-30T18:00:00Z" } as never });
    const line = await screen.findByText(/^Tap it by .+, or we decide\.$/);
    expect(line.textContent).not.toMatch(/payout waits|Louisiana Helpr decides/);
  });

  it("DEC-266: a seller who said no is told until when the buyer can ask us, and that the payout waits", async () => {
    show({ ...BASE, request: { ...REQ, status: "declined", report_until: "2026-10-24T19:00:00Z" } });
    expect(await screen.findByText(/^You said no to the refund\. Nikki can still ask us to decide until .+\. Your payout waits until then\.$/)).toBeTruthy();
  });

  it("FTU-1169: the button and its sheet use the same words", async () => {
    show({ ...BASE, side: "buyer", can_ask: false, request: REQ });
    expect(await screen.findByRole("button", { name: "Take back my request" })).toBeTruthy();
    expect(en["drf.withdrawTitle"]).toMatch(/^Take back/);
    expect(es["drf.cancelReq"]).toBe("Retirar mi pedido");
  });

  it("DEC-261: a part offer at or above the item price says why Send is dark, before the server refuses it", () => {
    expect(sendAnswerWhy("part", 4000, false, true, 4000)).toBe("Offer less than $40. To give it all back, choose Refund in full.");
    expect(sendAnswerWhy("part", 5000, false, true, 4000)).toMatch(/^Offer less than/);
    expect(sendAnswerWhy("part", 3999, false, true, 4000)).toBeNull();
    expect(es["drr.offerBelow"]).toContain(es["drf.full"]);
  });

  it("DEC-272: the collect time must be between now and 7 days out, and an out of range pick is not sent", () => {
    const now = new Date(2026, 11, 11, 10, 0);
    expect(collectWindow(now)).toEqual({ min: "2026-12-11T10:00", max: "2026-12-18T10:00" });
    expect(collectOutOfRange("2026-12-10T10:00", now)).toBe(true);
    expect(collectOutOfRange("2026-12-19T10:00", now)).toBe(true);
    expect(collectOutOfRange("2026-12-15T10:00", now)).toBe(false);
    const far = new Date(Date.now() + 30 * 86_400_000);
    const local = `${far.getFullYear()}-${String(far.getMonth() + 1).padStart(2, "0")}-${String(far.getDate()).padStart(2, "0")}T10:00`;
    expect(returnPickArgs({ way: "collect", day: "", local })).toBeNull();
    expect(en["drt.pickInWeek"]).toBe("Pick a time in the next 7 days.");
  });

  it("DEC-269: the safety block tells the person to send the report first, then tap Get help now", () => {
    render(<MemoryRouter><SafetyHelp orderId="o1" /></MemoryRouter>);
    expect(document.querySelector("[data-problem-send-first]")?.textContent).toBe("Send your report first so the money stays held, then tap Get help now.");
    expect(es["dpr.sendFirst"]).toMatch(/reporte/);
  });
});
