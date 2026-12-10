/**
 * Fix queue 1203, Q4-63 (Declutter: problems, refunds and returns, DeclutterRefundRequest part 1). One test per
 * finding, named by its id. Findings: Deep audits 1203/Declutter/findings.json (DEC-) and First-time user audit 1203/
 * full-audit-findings-from-journal.json (FTU-). The server half of DEC-250 is proven on the real chain in
 * src/test/pglite/declutterRefundAskAdmin.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           {v.can_report && <DeclutterRefundAskUs requestId={r.id} who={who} onDone={refresh} />} |           {null}
 * @mutate src/components/declutter/DeclutterRefundAskUs.tsx |     mutationFn: () => askAdminAfterNo(requestId, note), |     mutationFn: () => askAdminAfterNo(requestId, ""),
 * @mutate src/components/declutter/DeclutterRefundAskUs.tsx |         onConfirm={() => ask.mutate(undefined, { onSettled: () => setConfirming(false) })} |         onConfirm={() => setConfirming(false)}
 * @mutate supabase/migrations/20261209231500_dec250_declutter_refund_ask_admin.sql |   IF r.status <> 'declined' OR r.problem_id IS NOT NULL THEN |   IF r.problem_id IS NOT NULL THEN
 * @mutate src/lib/i18n/enDeclPanels.ts |   "drr.buyerSent": "{amount} was refunded.", |   "drr.buyerSent": "{amount} was refunded to your card.",
 * @mutate src/lib/i18n/enDeclRefund.ts |   "drf.takeBody": "{amount} comes back to you the way you paid, and you keep the item. This ends your refund request.", |   "drf.takeBody": "{amount} comes back to your card, and you keep the item. This ends your refund request.",
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";

const state = vi.hoisted(() => ({ view: null as unknown, askedUs: [] as unknown[][] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/problemPhotos", () => ({ PROBLEM_PHOTO_MAX: 3, PROBLEM_FORM_PHOTOS_READY: false, REFUND_FORM_PHOTOS_READY: false }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, confirmed_by: "auto", picked_up_at: null, seller_confirmed_at: null }),
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async () => state.view,
  askAdminAfterNo: async (...a: unknown[]) => { state.askedUs.push(a); return { result: "to_admin" }; },
}));

import { DeclutterRefundPanel, settledRefundWords } from "@/components/declutter/DeclutterRefundRequest";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

const BASE: RefundRequestView = {
  order_id: "o1", side: "buyer", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z",
  can_ask: false, can_report: true, items_cents: 4000, full_refund_cents: 4120, delivery_kept_cents: 0, request: null,
};
const DECLINED = {
  id: "r1", status: "declined" as const, reason: "not_received" as const, note: "Nothing on the porch.", answer_by: "2026-10-24T18:00:00Z",
  offer_cents: null, offer_answer_by: null, declined_at: "2026-10-23T19:00:00Z", return_by: null, returned_at: null,
  report_until: "2026-10-24T19:00:00Z", refund_cents: null, refund_status: null, created_at: "2026-10-23T18:00:00Z",
};

function show(view: RefundRequestView) {
  state.view = view;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterRefundPanel orderId="o1" who="Nikki" /></QueryClientProvider>);
}
afterEach(() => { cleanup(); state.askedUs = []; });

describe("Q4-63", () => {
  it("DEC-250: after the seller's no, one tap (with an optional note) asks us to decide; no report form to retype", async () => {
    show({ ...BASE, request: DECLINED });
    expect(await screen.findByText(/Think something's still wrong\? Ask us to decide by .+\./)).toBeTruthy();
    // The old path: the generic report form with its own reasons (no "I didn't get it") and a required note.
    expect(screen.queryByText("Ask Louisiana Helpr to look")).toBeNull();
    expect(screen.queryByText("I felt unsafe")).toBeNull();
    fireEvent.change(screen.getByLabelText("Anything to add? (optional)"), { target: { value: "I checked twice." } });
    fireEvent.click(screen.getByRole("button", { name: "Ask us to decide" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("We read what you and Nikki sent and decide. The money stays held until then.")).toBeTruthy();
    expect(state.askedUs).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Ask us" }));
    await waitFor(() => expect(state.askedUs).toEqual([["r1", "I checked twice."]]));
  });

  it("DEC-250: no button once the server says the window closed, or when Louisiana Helpr already decided", async () => {
    const { unmount } = show({ ...BASE, can_report: false, request: { ...DECLINED, report_until: null } });
    expect(await screen.findByText(/Nikki said no to a refund\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask us to decide" })).toBeNull();
    unmount();
    show({ ...BASE, request: { ...DECLINED, admin_decided: true } });
    await screen.findByText(/Louisiana Helpr decided/);
    expect(screen.queryByRole("button", { name: "Ask us to decide" })).toBeNull();
  });

  it("DEC-250: the server sends only a declined, undecided request of the caller's own, inside the problem window", () => {
    const sql = blankSqlComments(read("supabase/migrations/20261209231500_dec250_declutter_refund_ask_admin.sql"));
    expect(sql).toMatch(/IS DISTINCT FROM 'buyer' THEN\s+RAISE EXCEPTION 'refund_not_found'/);
    expect(sql).toMatch(/IF r\.status <> 'declined' OR r\.problem_id IS NOT NULL THEN/);
    expect(sql).toMatch(/IF NOT public\.declutter_problem_window_open\(o\.id\) THEN/);
    expect(sql).toMatch(/PERFORM public\.declutter_refund_request_to_admin\(r\.id,/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.declutter_refund_ask_admin\(uuid, text\) FROM PUBLIC, anon;/);
    // Spanish twins for every new word.
    for (const k of ["drf.askUs", "drf.askUsAdd", "drf.askUsTitle", "drf.askUsBody", "drf.askUsSend", "drf.askUsSent", "drf.askUsNotYet"] as const) {
      expect(enDeclRefund[k]).toBeTruthy();
      expect(esDeclRefund[k]).toBeTruthy();
    }
  });

  it("DEC-232 FTU-0816: no refund line tells a gift-card buyer it all went back to their card", () => {
    const lines = [
      settledRefundWords("buyer", { refund_cents: 1200, refund_status: "succeeded" }),
      settledRefundWords("buyer", { refund_cents: 1200, refund_status: "pending" }),
      settledRefundWords("buyer", { refund_cents: 1200, refund_status: "settled_by_hand" }),
      enDeclRefund["drf.takeBody"], enDeclRefund["drf.fullIs"], enDeclPanels["drr.buyerSent"], enDeclPanels["drr.buyerOnWay"],
    ];
    for (const l of lines) expect(l).not.toMatch(/your card/);
    expect(settledRefundWords("buyer", { refund_cents: 1200, refund_status: "pending" })).toBe("$12 is on its way back to you.");
    // A failed or held refund never says it is coming back.
    for (const s of ["failed", "held_for_review"]) expect(settledRefundWords("buyer", { refund_cents: 1200, refund_status: s })).not.toMatch(/on its way|coming back/);
    expect(read("src/components/declutter/CancelledOrderNote.tsx")).not.toMatch(/refunded to your card/);
  });
});
