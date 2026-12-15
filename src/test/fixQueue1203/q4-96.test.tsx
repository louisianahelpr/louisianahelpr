/**
 * Fix queue 1203, Q4-96 (Declutter: problems, refunds and returns; Wanted posts). One test per finding, named by its
 * id. Findings: Deep audits 1203/Declutter/findings.json (DEC-) and First-time user audit 1203/
 * full-audit-findings-from-journal.json (FTU-). The server halves of DEC-237 and DEC-421 run on a real database in
 * src/test/pglite/q496WantedOffersAndStrikeReasons.pglite.mjs (NEW_MIGRATION=skip turns 9 checks red, as committed 2026-12-10).
 *
 * @mutate src/components/declutter/DeclutterProblemForm.tsx |       invalidateProblemReads(qc, orderId); |       void 0;
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |     invalidateProblemReads(qc, orderId); |     void 0;
 * @mutate src/components/declutter/DeclutterProblemForm.tsx | reasons.filter(([r]) => !NO_SHOW_REASONS.includes(r)) | reasons.filter(() => true)
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   if (row?.no_show_reported_at \|\| row?.buyer_no_show_reported_at \|\| row?.seller_confirmed_at) return false; |   if (row?.no_show_reported_at \|\| row?.buyer_no_show_reported_at) return false;
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   return order.side === "buyer" && order.handover === "porch" ? "porch" : "show"; |   return "show";
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | <ProblemForm noShow={noShowKind(order, booking, porchSeller, handoverRow.data, !!problem)} | <ProblemForm
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |       {mine && (p.reporter_side === "buyer" \|\| p.reporter_side === "seller") && (returnAgreed |       {mine && (p.reporter_side === "buyer" \|\| p.reporter_side === "seller") && (false
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |         {t(side === "buyer" ? "dpr.takeBackBody.buyer" : "dpr.takeBackBody.seller")} |         {t("dpr.takeBackBody.seller")}
 * @mutate supabase/migrations/20261215194728_dec435_wanted_answer_again.sql |     PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'Offer on your Wanted post', |     PERFORM public.declutter_notify(w.user_id, 'new_offers', 'Offer on your Wanted post',
 * @mutate supabase/migrations/20261215195408_declutter_admin_refund_uses_return_steps.sql |     WHEN p_fault = 'seller' AND (p.reason = 'no_show' |     WHEN false AND (p.reason = 'no_show'
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";

const state = vi.hoisted(() => ({ problem: null as unknown, view: null as unknown, reported: [] as unknown[][] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/problemPhotos", () => ({ PROBLEM_PHOTO_MAX: 3, PROBLEM_FORM_PHOTOS_READY: false, REFUND_FORM_PHOTOS_READY: false }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  reportProblem: async (...a: unknown[]) => { state.reported.push(a); return "p1"; },
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, confirmed_by: "auto", picked_up_at: null, seller_confirmed_at: null }),
  fetchOrderProblem: async () => state.problem,
  handoverPhotoUrl: async () => null,
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async () => state.view,
  askAdminAfterNo: async () => ({ result: "to_admin" }),
}));

import { ProblemForm } from "@/components/declutter/DeclutterProblemForm";
import { DeclutterProblemSides } from "@/components/declutter/DeclutterProblemSides";
import { DeclutterRefundPanel } from "@/components/declutter/DeclutterRefundRequest";
import { noShowButtonShows, noShowKind } from "@/components/declutter/DeclutterNoShowAnswer";
import { STRIKE_REASONS, strikeReasonWords } from "@/lib/declutter/strikeReasons";
import { COMMON_PROBLEMS } from "@/pages/info/helpCenter/helpCenterContent";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

function client() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, "invalidateQueries");
  const keys = () => spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey?: unknown }).queryKey));
  return { qc, keys };
}
afterEach(() => { cleanup(); state.reported = []; state.problem = null; state.view = null; });

describe("Q4-96", () => {
  it("DEC-240: sending a report refreshes the order's own problem, its refund request and the refund to-dos", async () => {
    const { qc, keys } = client();
    render(<QueryClientProvider client={qc}><ProblemForm orderId="o1" side="buyer" stage="handover" open /></QueryClientProvider>);
    fireEvent.click(screen.getByText("Something else"));
    fireEvent.change(screen.getByLabelText(/Tell us what happened/i), { target: { value: "The legs were all wobbly." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(state.reported.length).toBe(1));
    await waitFor(() => expect(keys()).toEqual(expect.arrayContaining([
      '["declutter","problem","o1"]', '["declutter","refund-request","o1"]', '["declutter","my-refund-todos"]', '["declutter","problems"]',
    ])));
  });

  it("DEC-240: \"Ask us to decide\" on the refund panel refreshes the problem reads too", async () => {
    const { qc, keys } = client();
    state.view = {
      order_id: "o1", side: "buyer", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z", can_ask: false, can_report: true,
      items_cents: 4000, full_refund_cents: 4120, delivery_kept_cents: 0,
      request: { id: "r1", status: "declined", reason: "not_received", note: "Nothing on the porch.", answer_by: "2026-10-24T18:00:00Z",
        offer_cents: null, offer_answer_by: null, declined_at: "2026-10-23T19:00:00Z", return_by: null, returned_at: null,
        report_until: "2099-10-24T19:00:00Z", refund_cents: null, refund_status: null, created_at: "2026-10-23T18:00:00Z" },
    } satisfies RefundRequestView;
    render(<QueryClientProvider client={qc}><DeclutterRefundPanel orderId="o1" who="Nikki" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Ask us to decide" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Ask us" }));
    await waitFor(() => expect(keys()).toEqual(expect.arrayContaining(['["declutter","problem","o1"]', '["declutter","problems"]'])));
  });

  it("DEC-249 FTU-0809: while They didn't show is on the card, Report a problem leaves out the same claim and points to it", () => {
    const { qc } = client();
    const { unmount } = render(<QueryClientProvider client={qc}><ProblemForm orderId="o1" side="seller" stage="waiting" open noShow="show" /></QueryClientProvider>);
    expect(screen.queryByText("The buyer didn't come")).toBeNull();
    expect(screen.getByText("I felt unsafe")).toBeTruthy();
    expect(document.querySelector("[data-problem-use-no-show]")?.textContent).toBe("Nobody showed up? Use \"They didn't show\" instead. They get 24 hours to answer.");
    unmount();
    render(<QueryClientProvider client={qc}><ProblemForm orderId="o2" side="buyer" stage="waiting" open noShow="porch" /></QueryClientProvider>);
    expect(screen.queryByText("I didn't get it")).toBeNull();
    expect(document.querySelector("[data-problem-use-no-show]")?.textContent).toContain("\"It wasn't put out\"");
    cleanup();
    // No no-show button: the reasons stay as they were.
    render(<QueryClientProvider client={qc}><ProblemForm orderId="o3" side="seller" stage="waiting" open /></QueryClientProvider>);
    expect(screen.getByText("The buyer didn't come")).toBeTruthy();
    expect(document.querySelector("[data-problem-use-no-show]")).toBeNull();
  });

  it("DEC-249 FTU-0809: noShowButtonShows follows NoShowButton's rules, and the card passes it to Report a problem", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const slot = "2026-12-01T15:00:00Z", t = new Date(slot).getTime();
    const pickup = { side: "seller" as const, handover: "pickup_home" as const };
    expect(noShowButtonShows(pickup, slot, {}, t + 10 * 60_000)).toBe(false); // before 15 minutes
    expect(noShowButtonShows(pickup, slot, {}, t + 16 * 60_000)).toBe(true);
    expect(noShowButtonShows(pickup, slot, { no_show_reported_at: slot }, t + 16 * 60_000)).toBe(false);
    expect(noShowButtonShows(pickup, slot, { seller_confirmed_at: slot }, t + 16 * 60_000)).toBe(false);
    expect(noShowButtonShows({ side: "seller", handover: "porch" }, slot, {}, t + 16 * 60_000)).toBe(false); // porch photo first
    expect(noShowButtonShows({ side: "seller", handover: "porch" }, slot, { set_out_at: slot }, t + 16 * 60_000)).toBe(true);
    expect(noShowButtonShows({ side: "buyer", handover: "porch" }, slot, { set_out_at: slot }, t + 16 * 60_000)).toBe(false);
    const card = read("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(card).toContain("const report = !problem && !tookBack ? <ProblemForm noShow={noShowKind(order, booking, porchSeller, handoverRow.data, !!problem)} ");
    // The card's own kind: the porch buyer's button is "It wasn't put out"; nothing while a problem is open or before the time.
    const booked = { slot_start: slot, pickup_day: null } as unknown as Parameters<typeof noShowKind>[1];
    vi.setSystemTime(t + 16 * 60_000);
    expect(noShowKind(pickup, booked, false, {}, false)).toBe("show");
    expect(noShowKind({ side: "buyer", handover: "porch" }, booked, false, {}, false)).toBe("porch");
    expect(noShowKind(pickup, booked, false, {}, true)).toBeUndefined();
    expect(noShowKind(pickup, null, false, {}, false)).toBeUndefined();
    vi.setSystemTime(t + 5 * 60_000);
    expect(noShowKind(pickup, booked, false, {}, false)).toBeUndefined();
    vi.useRealTimers();
  });

  it("FTU-0809: Help's \"never arrived\" answer points to They didn't show, in English and Spanish", () => {
    const topic = COMMON_PROBLEMS.find((x) => x.id === "item-never-came");
    expect(topic?.steps[2]).toBe("If the seller doesn't show, tap They didn't show on the order 15 minutes after the time. The seller has 24 hours to answer. If they don't, you get everything back.");
    const es = read("src/pages/info/helpCenter/helpCenterContentEs.ts");
    expect(es).toContain("toque No se presentó en el pedido 15 minutos después de la hora");
    expect(es).not.toContain("reporte un problema desde el pedido antes de que la venta sea definitiva");
  });

  it("DEC-252: Take back says the refund request ends (buyer), and isn't offered once a return was agreed", async () => {
    const { qc } = client();
    state.problem = { id: "p1", order_id: "o1", status: "open", reason: "not_as_described", reporter_side: "buyer", note: "Cracked.", photo_paths: [] };
    const { unmount } = render(<QueryClientProvider client={qc}><DeclutterProblemSides orderId="o1" side="buyer" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Take back my report" }));
    expect(await screen.findByText(enDeclSell["dpr.takeBackBody.buyer"])).toBeTruthy();
    expect(enDeclSell["dpr.takeBackBody.buyer"]).toContain("If you asked for a refund, that request ends too.");
    unmount();
    // The order card's refund read says a return was agreed and the request went to us with this report.
    qc.setQueryData(["declutter", "refund-request", "o1"], { request: { status: "to_admin", return_way: "drop_off", problem_id: "p1" } });
    render(<QueryClientProvider client={qc}><DeclutterProblemSides orderId="o1" side="buyer" /></QueryClientProvider>);
    expect(await screen.findByText("A return was agreed on this sale, so we decide it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take back my report" })).toBeNull();
  });

  it("DEC-252: the seller's Take back body names the buyer's money, not a refund request", async () => {
    const { qc } = client();
    state.problem = { id: "p2", order_id: "o2", status: "open", reason: "no_show", reporter_side: "seller", note: "Never came.", photo_paths: [] };
    render(<QueryClientProvider client={qc}><DeclutterProblemSides orderId="o2" side="seller" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Take back my report" }));
    expect(await screen.findByText("We stop looking at it, and the buyer's money is no longer held for it. You can't report this sale again.")).toBeTruthy();
  });

  it("DEC-237: admin-decided strikes take the problem's reason; problem_decided is allowed and worded", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const decide = defs.get("declutter_admin_decide_problem");
    // DEC-238 (20261215195408) restated it verbatim but the after-handover full refund's return steps.
    expect(decide?.file).toContain("20261215195408_declutter_admin_refund_uses_return_steps.sql");
    const body = blankSqlComments(decide?.stmt ?? "");
    expect(body).not.toContain("CASE WHEN p_fault = 'seller' THEN 'not_as_described' ELSE 'not_picked_up' END");
    expect(body.match(/v_strike_reason,/g)?.length).toBe(3);
    expect(body).toContain("WHEN p_fault = 'seller' AND (p.reason = 'no_show' OR (p.reason = 'not_received' AND o.status = 'paid')) THEN 'seller_no_show'");
    expect(body).toContain("ELSE 'problem_decided' END;");
    expect(STRIKE_REASONS).toContain("problem_decided");
    expect(strikeReasonWords("problem_decided")).toBe("Our team looked at a problem on a Declutter sale and decided it was on you.");
    expect(esDeclSell["dsl.strike.r.problem_decided"]).toBeTruthy();
  });

  it("DEC-421: a seller's Wanted answer goes under the Offers switch, with no second email and a notice past 5", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const reply = defs.get("declutter_wanted_reply");
    expect(reply?.file).toMatch(/(20261211000500_q4_96_wanted_offers_switch_and_strike_reasons|20261215194728_dec435_wanted_answer_again)\.sql$/); // DEC-435 restated it
    const body = blankSqlComments(reply?.stmt ?? "");
    expect(body).toContain("PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'Offer on your Wanted post', v_message,");
    expect(body).not.toContain("declutter_wanted_email(");
    expect(body).toContain("ELSIF v_answers = 6 THEN");
    expect(body).toContain("PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'More offers on your Wanted posts',");
    // declutter_offers is emailed by the notice trigger (the reason the separate email could go).
    expect(blankSqlComments(read("supabase/migrations/20261210150000_notice_switches_match_what_they_send.sql"))).toMatch(/NEW\.type IN \('declutter_offers'/);
  });

  it("DEC-249 DEC-252: every new string is in English and Spanish, with no em dash", () => {
    const en = { ...enDeclBuy, ...enDeclSell } as Record<string, string>;
    const es = { ...esDeclPanels, ...esDeclSell } as Record<string, string>;
    for (const k of ["dpf.useNoShow", "dpf.useNotPutOut", "dpr.takeBackBody.buyer", "dpr.takeBackBody.seller", "dpr.returnAgreed", "dsl.strike.r.problem_decided"]) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(`${en[k]} ${es[k]}`).not.toContain("—");
    }
  });
});
