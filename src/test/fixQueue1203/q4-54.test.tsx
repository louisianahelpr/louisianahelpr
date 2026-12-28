/**
 * Fix queue 12-03, packet Q4-54 (Declutter: free items and donations). One test per finding, named by its id.
 * The SQL behaviour runs verbatim in PGlite:
 *   DEC-526 FTU-1160  src/test/pglite/q454RefundedHelprAndNoShowNotice.pglite.mjs  ALL PASS; 4 FAIL with NEW_MIGRATION=skip
 *   DEC-495           src/test/pglite/q454EnjoyNoticeOpensTheReview.pglite.mjs     ALL PASS; 6 FAIL with NEW_MIGRATION=skip
 * The linked card with its review sheet, and the folded head's FTU-1159 line, are mounted in q4-54-linked-review.test.tsx.
 * Already fixed on the train, not repeated here: FTU-0807 (FTU-1146 put the porch buyer's photo inside "I got it"; the
 * porch-out notice says "Pick it up, then tap I got it", 20261203232757), FTU-1160's card half ("I was there",
 * FTU-0802), DEC-166's folded shield (FTU-1171).
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.handover === "meetup" && !problem && !noShowWaiting && <MeetupTips | {false && <MeetupTips
 * @mutate src/components/declutter/DeclutterOrderBits.tsx |         {side === "buyer" && <li>{t("dbk.meet.check")}</li>} |
 * @mutate src/components/declutter/DeclutterPorchOutTime.tsx |   if (windowWords) return null; |
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {waitsForSlot && !free && <p className="mt-1 text-ds-13 text-muted-foreground" data-got-it-asks=""> | {false && <p data-got-it-asks="">
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |     if (!v.can_ask) return reportOther; |     if (!v.can_ask) return null;
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           {reportOther}\n |           \n
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   const reportOther = canReport && !problemOpen ? | const reportOther = false ?
 * @mutate src/components/declutter/DeclutterAddHelpr.tsx | {booked.length > 0 && info.data.status === "refunded" && <p | {false && <p
 * @mutate src/lib/declutter/setupHelpr.ts | raw.status === "handed_over" \|\| raw.status === "refunded" ? raw.status : "paid" | raw.status === "handed_over" ? "handed_over" : "paid"
 * @mutate src/components/declutter/useReviewAction.ts |   return Number.isFinite(handedAt) && handedAt + REVIEW_WINDOW_MS > now; |   return Number.isFinite(handedAt);
 * @mutate src/components/declutter/useReviewAction.ts |   if (!on \|\| mine.data !== false) return false; |   if (!on) return false;
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           if (reviewNext) markReviewPrompt(view.orderId);\n |
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | view={reviewNext ? { ...view, action: REVIEW_ACTION } : tookBack | view={tookBack
 * @mutate supabase/migrations/20261209200500_q4_54_no_show_notice_and_refunded_helpr.sql |   IF FOUND AND o.status = 'refunded'\n | IF false\n
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql | not the bare Buying tab.\n      format('/declutter?tab=buying&order=%s&review=1', o.id), o.seller_id); | not the bare Buying tab.\n      '/declutter?view=cart', o.seller_id);
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |     format('/declutter?tab=buying&order=%s&review=1', o.id), o.seller_id);\n  END IF; |     '/declutter?view=cart', o.seller_id);\n  END IF;
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments } from "@/test/helpers/blankNonCode";

const fx = vi.hoisted(() => ({
  pickupTimes: [] as unknown[],
  refund: null as unknown,
  setup: null as unknown,
  reviewed: false as boolean | null,
  handover: {} as Record<string, unknown>,
  rpc: null as unknown,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: fx.rpc, error: null }) } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()),
  fetchOrderPickupTimes: async () => fx.pickupTimes,
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async () => fx.refund,
}));
vi.mock("@/lib/declutter/setupHelpr", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/setupHelpr")>()),
  fetchSetupHelpr: async () => fx.setup,
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchIReviewed: async () => fx.reviewed,
  fetchMyHandover: async () => fx.handover,
}));

import { MeetupTips } from "@/components/declutter/DeclutterOrderBits";
import { PorchOutTime } from "@/components/declutter/DeclutterPorchOutTime";
import { DeclutterRefundPanel } from "@/components/declutter/DeclutterRefundRequest";
import { AddHelprPanel } from "@/components/declutter/DeclutterAddHelpr";
import { REVIEW_ACTION, useReviewAction } from "@/components/declutter/useReviewAction";
import type { PaidOrder } from "@/components/declutter/paidOrders";
import type { MyBooking } from "@/lib/declutter/handover";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const root = process.cwd();
const src = (p: string) => blankComments(readFileSync(join(root, p), "utf8"));
let qc: QueryClient;
function wrap(node: ReactNode) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}
const hookWrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;

beforeEach(() => {
  fx.pickupTimes = [];
  fx.refund = null;
  fx.setup = null;
  fx.reviewed = false;
  fx.handover = {};
  localStorage.clear();
});
afterEach(cleanup);

describe("Q4-54 Declutter free items and donations", () => {
  it("DEC-166: a paid meetup shows meet-safely tips to both sides, under the meetup panel, like the door tips", () => {
    const buyer = wrap(<MeetupTips side="buyer" />);
    expect(screen.getByText("Before you meet")).toBeInTheDocument();
    expect(screen.getByText(enDeclBuy["dbk.meet.daylight"])).toBeInTheDocument();
    expect(screen.getByText("Bring someone with you.")).toBeInTheDocument();
    expect(screen.getByText("Look the item over before you tap I got it.")).toBeInTheDocument();
    expect(screen.getByText("Never pay outside the app.")).toBeInTheDocument();
    buyer.unmount();
    wrap(<MeetupTips side="seller" />);
    expect(screen.getByText("Never take payment outside the app.")).toBeInTheDocument();
    expect(screen.queryByText("Look the item over before you tap I got it.")).toBeNull();
    const views = src("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(views).toContain('{order.handover === "meetup" && !problem && !noShowWaiting && <MeetupTips side={order.side} />');
    for (const k of ["dbk.meet.daylight", "dbk.meet.check", "dbk.meet.payInApp", "dbk.meet.takeInApp"] as const) {
      expect(esDeclPanels[k], k).toBeTruthy();
      expect(esDeclPanels[k]).not.toBe(enDeclBuy[k]);
    }
  });

  it("FTU-0808: a porch booking at the checkout window does not ask the seller 'When will it be out?'; an old porch time still does", async () => {
    const order = { orderId: "o1", side: "seller", handover: "porch", lines: [] } as unknown as PaidOrder;
    const booking = { order_id: "o1", slot_start: "2026-12-12T21:00:00Z", pickup_day: null, porch_mode: null, porch_until: null } as unknown as MyBooking;
    const old = wrap(<PorchOutTime order={order} booking={booking} posted={false} />);
    expect(await screen.findByRole("button", { name: "Out all day" })).toBeInTheDocument();
    old.unmount();
    fx.pickupTimes = [{ id: "o1", pickup_slot_start: "2026-12-12T21:00:00Z", pickup_slot_end: "2026-12-12T23:00:00Z", book_by: null }];
    const windowed = wrap(<PorchOutTime order={order} booking={booking} posted={false} />);
    // Wait for the DATA (the order's checkout window reached the cache), then assert the question is gone: the first
    // paint, before the window arrives, is no proof (waitForEmptyIsVacuous).
    const windowArrived = () => qc.getQueryCache().findAll().some((q) => q.state.status === "success" && q.state.data === fx.pickupTimes);
    await waitFor(() => expect(windowArrived()).toBe(true));
    expect(windowed.container.querySelector("[data-porch-out-line]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Out all day" })).toBeNull();
  });

  it("FTU-1159: under the buyer's I got it at a door pickup or meetup, a line says it asks first and nobody is paid on a problem", () => {
    const views = src("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(views).toMatch(/\{waitsForSlot && !free && <p className="mt-1 text-ds-13 text-muted-foreground" data-got-it-asks="">\{t\("dho\.gotItAsks"\)/);
    expect(enDeclBuy["dho.gotItAsks"]).toBe("I got it asks you first. If something's wrong with it, say so there and nobody is paid.");
    expect(esDeclPanels["dho.gotItAsks"]).toMatch(/nadie recibe el pago/);
    // The sheet already says the money waits for our look (FTU-1148's dhs.weLookTap).
    expect(src("src/components/declutter/DeclutterHandoverSheets.tsx")).toContain('t("dhs.weLookTap")');
  });

  it("DEC-235: while a refund can be asked or after it was taken back, the buyer can still report 'I felt unsafe' or anything else", async () => {
    const base = { order_id: "o1", side: "buyer", handed_over: true, window_ends_at: "2026-12-10T18:00:00Z", can_ask: true, can_report: true,
      items_cents: 2000, full_refund_cents: 1900, delivery_kept_cents: 0, request: null };
    fx.refund = base;
    const one = wrap(<DeclutterRefundPanel orderId="o1" who="Ana" />);
    expect(await screen.findByText(enDeclRefund["drf.reportOther"])).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Report a problem" })).toBeInTheDocument();
    one.unmount();
    fx.refund = { ...base, can_ask: false, request: { status: "withdrawn" } };
    const two = wrap(<DeclutterRefundPanel orderId="o1" who="Ana" />);
    expect(await screen.findByText(enDeclRefund["drf.reportOther"])).toBeInTheDocument();
    two.unmount();
    // The refund window is over (can_ask false) but the server still takes a report: the report is offered alone.
    fx.refund = { ...base, can_ask: false };
    const three = wrap(<DeclutterRefundPanel orderId="o1" who="Ana" />);
    expect(await screen.findByText(enDeclRefund["drf.reportOther"])).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: enDeclRefund["drf.ask"] })).toBeNull();
    three.unmount();
    // The server no longer takes a report (window over, or one is open): nothing extra.
    fx.refund = { ...base, can_report: false };
    wrap(<DeclutterRefundPanel orderId="o1" who="Ana" />);
    await screen.findByRole("button", { name: enDeclRefund["drf.ask"] });
    expect(screen.queryByText(enDeclRefund["drf.reportOther"])).toBeNull();
    expect(esDeclRefund["drf.reportOther"]).toMatch(/inseguro/);
  });

  it("DEC-526: a refunded order keeps the Helpr job already booked in view, with what to do about it", async () => {
    fx.setup = { order_id: "o1", status: "refunded", handover: "pickup_home", items: [], item_details: [], pickup_at: null,
      jobs: [{ job_id: "j1", title: "Move my chair", category: "moving", status: "open", payment_status: "held" }] };
    wrap(<AddHelprPanel orderId="o1" bookedOnly />);
    expect(await screen.findByRole("link", { name: "Move my chair" })).toBeInTheDocument();
    expect(screen.getByText(enDeclDeliver["ddw.add.stillBooked"])).toBeInTheDocument();
    expect(esDeclDeliver["ddw.add.stillBooked"]).toMatch(/Sigue reservado/);
    // The real reader keeps "refunded" (it used to read every non-handed-over status as "paid").
    const real = await vi.importActual<typeof import("@/lib/declutter/setupHelpr")>("@/lib/declutter/setupHelpr");
    fx.rpc = { order_id: "o1", status: "refunded", handover: "pickup_home", items: [], item_details: [], pickup_at: null, jobs: [] };
    expect((await real.fetchSetupHelpr("o1")).status).toBe("refunded");
    fx.rpc = { order_id: "o1", status: "paid", handover: "pickup_home", items: [], pickup_at: null, jobs: [] };
    expect((await real.fetchSetupHelpr("o1")).status).toBe("paid");
    // The newest declutter_setup_helpr answers a refunded order with the buyer's own jobs and nothing to offer
    // (run verbatim in src/test/pglite/q454RefundedHelprAndNoShowNotice.pglite.mjs).
    const def = effectiveDefs(join(root, "supabase/migrations")).get("declutter_setup_helpr");
    expect(def?.file).toBe("20261209200500_q4_54_no_show_notice_and_refunded_helpr.sql");
    expect(def?.stmt ?? "").toMatch(/IF FOUND AND o\.status = 'refunded'[\s\S]*?j\.customer_id = v_uid\) THEN[\s\S]*?'items', '\[\]'::jsonb/);
  });

  it("DEC-495: a done, unreviewed order's one action is Leave a review once the check window is over", async () => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    fx.handover = { confirmed_at: new Date(Date.now() - 2 * 86_400_000).toISOString() };
    const shown = renderHook(() => useReviewAction("o1", true), { wrapper: hookWrapper });
    await waitFor(() => expect(shown.result.current).toBe(true));
    shown.unmount();
    expect(REVIEW_ACTION).toBe("Leave a review");
    // Already reviewed (server), reviewed on this device, not eligible, or past the 14-day window: no button.
    for (const set of [
      () => { fx.reviewed = true; },
      () => { localStorage.setItem("declutter-reviewed:o1:buyer", "1"); },
      () => { fx.handover = { confirmed_at: new Date(Date.now() - 15 * 86_400_000).toISOString() }; },
    ]) {
      fx.reviewed = false; fx.handover = { confirmed_at: new Date(Date.now() - 2 * 86_400_000).toISOString() }; localStorage.clear();
      set();
      qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const r = renderHook(() => useReviewAction("o1", true), { wrapper: hookWrapper });
      await new Promise((res) => setTimeout(res, 20));
      expect(r.result.current).toBe(false);
      r.unmount();
    }
    const off = renderHook(() => useReviewAction("o1", false), { wrapper: hookWrapper });
    expect(off.result.current).toBe(false);
    const views = src("src/components/declutter/DeclutterHandoverViews.tsx");
    // DBU-09 review: with the report taken back, "It wasn't put out" is not offered (the server refuses it).
    expect(views).toContain(`view={reviewNext ? { ...view, action: REVIEW_ACTION } : tookBack && view.action === "It wasn't put out" ? { ...view, action: null } : view}`);
    expect(views).toContain("if (reviewNext) markReviewPrompt(view.orderId);");
    expect(views).toMatch(/useReviewAction\(order\.orderId, !!view && !view\.action && view\.facts\.done && !view\.facts\.checkOpen && !view\.facts\.cancelled && !problem && !refundStatus && !fullRefund/);
    expect(src("src/components/declutter/BuyingOrders.tsx")).toContain('"Leave a review": "dbuy.act.review"');
    expect(esDeclPanels["dbuy.act.review"]).toBe("Dejar una reseña");
    // Review follow-up: the buyer's "Enjoy your item" notices (free and paid) open this order with the review sheet up
    // (run verbatim in src/test/pglite/q454EnjoyNoticeOpensTheReview.pglite.mjs).
    const def = effectiveDefs(join(root, "supabase/migrations")).get("declutter_complete_handover");
    // Q4-34 (20261210130000) restated it next, verbatim plus the seller's and giver's review asks.
    // Q4-34 review (20261210200527) restated it again: the seller-side links open the review sheet too.
    // Q4-64 DEC-286 (20261211001000) restated it again: the payout words say You › Money.
    expect(def?.file).toBe("20261222070202_ftu1456_add_your_bank_notice_words.sql");
    const body = def?.stmt ?? "";
    expect(body).toMatch(/Leave the giver a review\.', public\.declutter_order_items_named\(o\.id\)\),\s*(?:--[^\n]*\n\s*)?format\('\/declutter\?tab=buying&order=%s&review=1', o\.id\), o\.seller_id\)/);
    expect(body).toMatch(/You can add a tip for your Helpr in Buying\.' ELSE '' END,\s*(?:--[^\n]*\n\s*)?format\('\/declutter\?tab=buying&order=%s&review=1', o\.id\), o\.seller_id\)/);
    expect(body).not.toContain("'/declutter?view=cart'");
  });

  it("FTU-1160: the seller's first no-show report tells the buyer how to say they were there (paid and free), in Spanish too", () => {
    const def = effectiveDefs(join(root, "supabase/migrations")).get("declutter_report_no_show");
    expect(def?.file).toBe("20261228061307_dbu_porch_pickup_one_table_of_states.sql"); // DEC-175 restated it (the second report opens the buyer's 24 hours); the first-miss notices are unchanged
    const body = def?.stmt ?? "";
    expect(body.match(/If you were there, report it on your order\./g)?.length).toBe(2);
    const paid = "The seller says you did not show up. You can book one new time before your 7-day pickup deadline. Miss again and the sale is cancelled with a strike. If you were there, report it on your order.";
    expect(body).toContain(paid);
    expect(noticeInSpanish(paid)).toMatch(/Si usted sí fue, repórtelo en su pedido\.$/);
    expect(noticeInSpanish('The giver says you didn\'t come for "Lamp". You can pick one new time. Miss again and it goes back up, you get a strike, and you can\'t ask for free items for 30 days. If you were there, report it on your order.'))
      .toMatch(/^Quien lo regala dice que usted no vino por "Lamp"\..*repórtelo en su pedido\.$/);
  });
});
