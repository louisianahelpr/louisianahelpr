/**
 * Fix queue 1203, Q4-18 + Q4-63 (Declutter: after payment, and problems / refunds / returns). One test per finding,
 * named by its id. Findings: Deep audits 1203/Declutter/findings.json (DEC-) and First-time user audit 1203/
 * full-audit-findings-from-journal.json (FTU-).
 *
 * @mutate src/components/declutter/DeclutterPickupDayCard.tsx |     if (window) return t("dbuy.pd.todayAt", { time: clockOnlyWords(window.start, window.end) }); |
 * @mutate src/components/declutter/DeclutterPickupDayCard.tsx |     return b.porch_mode === "all_day" ? t("dbuy.pd.todayAnyTime") : t("dbuy.pd.today"); |     return t("dbuy.pd.todayAnyTime");
 * @mutate src/components/declutter/OrderTalkStep.tsx |     step = sellerPickupStep(base, handover.data, | step = ((x: NextStepValue, ..._r: unknown[]) => x)(base, handover.data,
 * @mutate src/components/declutter/OrderTalkStep.tsx |   return <StepLine orderId={orderId} side="buyer" step={view.next} action={null} />; |   return <StepLine orderId={orderId} side="buyer" step={view.next} action={view.action} />;
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | <Link to="/support" className="link-standard font-semibold" data-order-talk-help="">{tr("cp.ot.helpLink")}</Link> |
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | (!!handover.data?.picked_up_at && !handover.data?.seller_confirmed_at) | !!handover.data?.picked_up_at
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   const [reason, setReason] = useState<RefundReason \| null>(null); |   const [reason, setReason] = useState<RefundReason \| null>("not_as_described");
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           : !note.trim() ? <p className="text-ds-12 text-muted-foreground" data-refund-ask-why="">{t("drr.writeNote", { who })}</p> : null} |           : null}
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   if (status === "pending") return decided + t("drr.buyerOnWay", { amount }); |
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   if (side === "seller") return decided + t(sent ? "drr.sellerGot" : "drr.sellerGetting", { amount }); |   if (side === "seller") return decided + t("drr.sellerGot", { amount });
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   if (choice === "part" && offerCents === null) return t("drr.enterAmount", { price: refundDollars(itemsCents) }); |
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |       {!note.trim() && <p className="text-ds-12 text-muted-foreground" data-no-show-why="">{t("drr.sayWhatHappened")}</p>} |
 * @mutate src/lib/i18n/enChatParts.ts |   "cp.safety": "Keep chats and payments on Helpr. The money is held until the work is approved, and you can report a problem from the job.", |   "cp.safety": "Keep chats and payments on Helpr so your job stays covered.",
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";
import type { MyBooking } from "@/lib/declutter/handover";
import type { PickupToday } from "@/lib/declutter/pickupDay";

const state = vi.hoisted(() => ({
  view: null as unknown,
  asked: [] as unknown[][],
  handover: { confirmed_by: "auto", picked_up_at: null, seller_confirmed_at: null } as Record<string, string | null>,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/problemPhotos", () => ({ PROBLEM_PHOTO_MAX: 3, PROBLEM_FORM_PHOTOS_READY: false, REFUND_FORM_PHOTOS_READY: false }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, ...state.handover }),
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async () => state.view,
  askRefund: async (...a: unknown[]) => { state.asked.push(a); return { result: "asked" }; },
}));

import { DeclutterRefundPanel, sendAnswerWhy, settledRefundWords } from "@/components/declutter/DeclutterRefundRequest";
import { timeWords } from "@/components/declutter/DeclutterPickupDayCard";
import { sellerPickupStep } from "@/components/declutter/DeclutterPorchHandover";
import { clockOnlyWords } from "@/lib/declutter/orderPickupTimes";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { t } from "@/lib/i18n/language";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const read = (path: string) => blankComments(readFileSync(resolve(process.cwd(), path), "utf8"));

const BASE: RefundRequestView = {
  order_id: "o1", side: "buyer", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z",
  can_ask: true, can_report: true, items_cents: 4000, full_refund_cents: 4120, delivery_kept_cents: 0, request: null,
};

function showRefund(view: RefundRequestView) {
  state.view = view;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  // The card's handover row is already read (same key), so the reasons reflect it from the first frame.
  qc.setQueryData(["declutter", "handover", "o1"], { order_id: "o1", ...state.handover });
  return render(<QueryClientProvider client={qc}><DeclutterRefundPanel orderId="o1" who="Nikki" /></QueryClientProvider>);
}

beforeEach(() => {
  state.asked = [];
  state.handover = { confirmed_by: "auto", picked_up_at: null, seller_confirmed_at: null };
});
afterEach(cleanup);

describe("Q4-18: after payment", () => {
  const porchToday = (over: Partial<MyBooking> = {}): PickupToday => ({
    order: { orderId: "p", handover: "porch", status: "paid", lines: [] },
    booking: { order_id: "p", slot_start: null, slot_end: null, porch_mode: null, porch_until: null, ...over },
    onWay: false,
  });
  // h o'clock (CST, UTC-6; an hour later in CDT, still the same day) on Louisiana's today: timeWords reads the Central day
  // (FTU-0832), so a device-local "today" was another day on CI (UTC) every evening from 6 PM Central.
  const todayAt = (h: number) => {
    const [y, m, d] = jobLocalDateISO().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, h + 6)).toISOString();
  };

  it("DEC-178 / FTU-1153: a porch window booked today reads 'Today, 3–5 PM', never 'Today, any time'", () => {
    expect(clockOnlyWords("2026-11-07T21:00:00Z", "2026-11-07T23:00:00Z")).toBe("3–5 PM");
    const start = todayAt(12);
    const end = todayAt(14);
    const row = { id: "p", book_by: null, pickup_slot_start: start, pickup_slot_end: end };
    const words = timeWords(porchToday(), row);
    expect(words).toBe(`Today, ${clockOnlyWords(start, end)}`);
    expect(words).not.toMatch(/any time/);
    // The seller left it out longer than the window: "until".
    expect(timeWords(porchToday({ porch_until: todayAt(18) }), row)).toBe(`Today, until ${clockOnlyWords(todayAt(18))}`);
    // "Any time" only for an old whole-day porch booking; otherwise just "Today".
    expect(timeWords(porchToday({ porch_mode: "all_day" }), null)).toBe("Today, any time");
    expect(timeWords(porchToday(), null)).toBe("Today");
    // FTU-1153: the slot branch and the place error read from enDeclBuy, with Spanish twins.
    expect(enDeclBuy["dbuy.pd.slot"]).toBe("Today, {start} to {end}");
    expect(esDeclPanels["dbuy.pd.slot"]).toMatch(/\{start\}.*\{end\}/);
    expect(esDeclPanels["dbuy.pd.placeFailed"]).toBeTruthy();
    const card = read("src/components/declutter/DeclutterPickupDayCard.tsx");
    expect(card).not.toContain("`Today, ${");
    expect(card).toContain('t("dbuy.pd.placeFailed")');
    // The porch window line tells the buyer to wait for the photo (en and es).
    expect(enDeclBuy["dbuy.nx.porchChosen"]).toBe("Pickup {chosen} · porch. Wait for the porch photo before you go.");
    expect(esDeclPanels["dbuy.nx.porchChosen"]).toMatch(/Espere la foto del porche/);
    expect(esDeclPanels["dbuy.pd.todayAt"]).toBe("Hoy, {time}");
  });

  it("DEC-180: the chat's seller line and the card's say the same once the buyer reported a no-show or the time passed", () => {
    const base = { who: "you" as const, text: "have it ready at the door", by: "Pickup Thu 12/3, 3:00 PM" };
    const o = { side: "seller" as const, handover: "pickup_home" as const, at: 1, done: false };
    const reported = sellerPickupStep(base, { no_show_answer_by: "2026-12-04T21:00:00Z", no_show_reported_at: "2026-12-03T21:30:00Z" },
      { slot_start: "2026-12-03T21:00:00Z", pickup_day: null }, o);
    expect(reported.who).toBe("you");
    expect(reported.text).toMatch(/^Answer the buyer's report by /);
    const passed = sellerPickupStep(base, { no_show_answer_by: null, no_show_reported_at: null }, { slot_start: "2020-01-01T15:00:00Z", pickup_day: null }, o);
    expect(passed).toEqual({ who: "info", text: t("dsl.nx.pickupPassed") });
    // Before the time, and on a porch sale, the card's own line stays.
    expect(sellerPickupStep(base, null, { slot_start: "2099-01-01T15:00:00Z", pickup_day: null }, o)).toBe(base);
    expect(sellerPickupStep(base, { no_show_answer_by: "2026-12-04T21:00:00Z" }, { slot_start: null, pickup_day: null }, { ...o, handover: "porch" })).toBe(base);
    // The chat calls the same function the card does.
    const chat = read("src/components/declutter/OrderTalkStep.tsx");
    expect(chat).toMatch(/step = sellerPickupStep\(base, handover\.data,/);
    expect(read("src/components/declutter/DeclutterPorchHandover.tsx")).toMatch(/const doneWhen = sellerPickupStep\(doneWhen1, h\.data,/);
  });

  it("FTU-0812: the buyer's chat step line has no button with the rule's raw English action name", () => {
    const chat = read("src/components/declutter/OrderTalkStep.tsx");
    expect(chat).toContain('<StepLine orderId={orderId} side="buyer" step={view.next} action={null} />');
    expect(chat).not.toMatch(/action=\{view\.action\}/);
  });

  it("DEC-181: an ended order chat points to Contact support (FTUD-270: straight to /support), not a Report a problem button that is gone", () => {
    expect(enChatParts["cp.ot.stillRead"]).not.toMatch(/Report a problem/);
    expect(esChatParts["cp.ot.stillRead"]).not.toMatch(/Reportar un problema/);
    expect(enChatParts["cp.ot.helpLink"]).toBe("Write to us.");
    expect(esChatParts["cp.ot.helpLink"]).toBe("Escríbanos.");
    expect(read("src/components/declutter/DeclutterOrderTalk.tsx")).toContain('<Link to="/support" className="link-standard font-semibold" data-order-talk-help="">{tr("cp.ot.helpLink")}</Link>');
  });

  it("FTU-0462: the chat safety banner and the blocked-message reasons never say 'covered'", () => {
    expect(enChatParts["cp.safety"]).toBe("Keep chats and payments on Helpr. The money is held until the work is approved, and you can report a problem from the job.");
    expect(esChatParts["cp.safety"]).not.toMatch(/protegido|cubierto/);
    const whyKeys = ["msg.vd.manyWhy", "msg.vd.why.payment_app", "msg.vd.why.direct_pay", "msg.vd.app.manyWhy"] as const;
    for (const k of whyKeys) {
      expect(enMessages[k]).not.toMatch(/covered/);
      expect(enMessages[k]).toMatch(/holds the money until the work is approved/);
      expect(enMessages[k]).not.toMatch(/—/);
      expect(esMessages[k]).not.toMatch(/cubierto/);
    }
    expect(read("src/components/richMessageInput/ViolationDialog.tsx")).not.toMatch(/covered/);
  });
});

describe("Q4-63: problems, refunds and returns", () => {
  it("DEC-239: a seller's own 'Picked up' photo does not hide 'Never got it' from the buyer", async () => {
    state.handover = { confirmed_by: "auto", picked_up_at: "2026-10-23T18:00:00Z", seller_confirmed_at: "2026-10-23T18:00:00Z" };
    showRefund(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    expect(screen.getByRole("radio", { name: "Never got it" })).toBeInTheDocument();
    cleanup();
    // The buyer's own pickup photo (no seller confirmation) still hides it.
    state.handover = { confirmed_by: "auto", picked_up_at: "2026-10-23T18:00:00Z", seller_confirmed_at: null };
    showRefund(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    expect(screen.queryByRole("radio", { name: "Never got it" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Damaged" })).toBeInTheDocument();
  });

  it("DEC-258 / FTU-1168: the refund form shows its question, picks nothing, and says the 24 hours before Send", async () => {
    showRefund(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    expect(document.querySelector("[data-refund-ask-question]")?.textContent).toBe("What's wrong?");
    for (const r of screen.getAllByRole("radio")) expect(r.getAttribute("aria-checked")).toBe("false");
    const facts = document.querySelector("[data-refund-ask-facts]")!;
    expect(facts.className).toContain("text-ds-13");
    expect(facts.querySelectorAll("p")).toHaveLength(4); // FTUD-76 added when the money arrives
    expect(facts.textContent).toContain("Nikki has 24 hours to refund it all, offer part, or say no. If they don't answer, we decide.");
    expect(facts.textContent).not.toMatch(/back to your card/);
    expect((screen.getByLabelText("Tell Nikki what's wrong (needed)") as HTMLTextAreaElement).placeholder).toBe("What's wrong with it? Photos help.");
  });

  it("DEC-254 / FTU-0817: a dark Send says why, and sends the reason picked", async () => {
    showRefund(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    const send = screen.getByRole("button", { name: "Send to the seller" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(document.querySelector("[data-refund-ask-why]")?.textContent).toBe("Pick what's wrong.");
    fireEvent.click(screen.getByRole("radio", { name: "Damaged" }));
    expect(send.disabled).toBe(true);
    expect(document.querySelector("[data-refund-ask-why]")?.textContent).toBe("Write a few words so Nikki knows what's wrong.");
    fireEvent.change(screen.getByLabelText("Tell Nikki what's wrong (needed)"), { target: { value: "The leg is cracked." } });
    expect(document.querySelector("[data-refund-ask-why]")).toBeNull();
    fireEvent.click(send);
    await waitFor(() => expect(state.asked).toEqual([["o1", "damaged", "The leg is cracked.", []]]));
    // The seller's Send answer, and the other three dark Sends.
    expect(sendAnswerWhy(null, null, false, false, 4000)).toBe("Pick your answer.");
    expect(sendAnswerWhy("part", null, false, false, 4000)).toBe("Enter an amount below $40.");
    expect(sendAnswerWhy("full", null, false, false, 4000)).toBe("Pick how it comes back and when.");
    expect(sendAnswerWhy("full", null, true, false, 4000)).toBeNull();
    expect(sendAnswerWhy("part", 1000, false, false, 4000)).toBeNull();
    expect(read("src/components/declutter/DeclutterProblemSides.tsx")).toContain('{!note.trim() && <p className="text-ds-12 text-muted-foreground" data-side-why="">{t("drr.writeSide")}</p>}');
    expect(read("src/components/declutter/DeclutterNoShowAnswer.tsx")).toContain('{!note.trim() && <p className="text-ds-12 text-muted-foreground" data-no-show-why="">{t("drr.sayWhatHappened")}</p>}');
    expect(read("src/components/declutter/DeclutterRefundReturn.tsx")).toContain('{address.trim().length < 5 && <p className="text-ds-12 text-muted-foreground" data-return-addr-why="">{t("drr.fullAddress")}</p>}');
    expect(esDeclPanels["drr.writeNote"]).toMatch(/\{who\}/);
  });

  it("DEC-251: the settled refund line speaks to each side by the refund's real status, and the decision is said once", () => {
    expect(settledRefundWords("buyer", { refund_cents: 3301, refund_status: "pending", admin_decided: true })).toBe("We decided to refund you. $33.01 is on its way back to you.");
    expect(settledRefundWords("buyer", { refund_cents: 3301, refund_status: "succeeded" })).toBe("$33.01 was refunded.");
    for (const s of ["failed", "held_for_review"]) {
      expect(settledRefundWords("buyer", { refund_cents: 3301, refund_status: s })).toBe("Your $33.01 refund is taking longer than usual. We're on it and will message you.");
    }
    expect(settledRefundWords("seller", { refund_cents: 3301, refund_status: "pending" })).toBe("The buyer is getting $33.01 back.");
    // settled_by_hand: the refund was already paid by hand, so neither side reads a slow or still-coming line.
    expect(settledRefundWords("buyer", { refund_cents: 3301, refund_status: "settled_by_hand" })).toBe("$33.01 was refunded.");
    expect(settledRefundWords("seller", { refund_cents: 3301, refund_status: "settled_by_hand" })).toBe("The buyer got $33.01 back.");
    expect(settledRefundWords("seller", { refund_cents: 3301, refund_status: "succeeded", admin_decided: true })).toBe("We decided to refund the buyer. The buyer got $33.01 back.");
    expect(read("src/components/declutter/DeclutterHandoverViews.tsx")).toContain("!(body && refundRequests && items > 0 && refund.data?.request?.admin_decided) && <Suspense fallback={null}><DeclutterProblemDecided");
  });
});
