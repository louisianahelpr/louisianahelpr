/**
 * DEC-263 (dfix-a-1212): a seller who takes back their own report after the buyer's no-show answer time ran out is
 * closed against at the next sweep (seller_no_show: full refund to the buyer, a strike). The confirm now says so
 * first; with time left, or with no no-show report, it reads as before.
 *
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |     && new Date(handover.data.no_show_answer_by).getTime() <= Date.now(); |     && false;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ handover: {} as Record<string, unknown> }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, ...state.handover }),
  fetchOrderProblem: async () => ({ id: "p1", status: "open", reporter_side: "seller", reason: "other", note: "They never came.", photo_paths: [] }),
  handoverPhotoUrl: async () => null,
  withdrawProblem: vi.fn(),
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async () => null,
}));

import { DeclutterProblemSides } from "@/components/declutter/DeclutterProblemSides";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

afterEach(() => { cleanup(); state.handover = {}; });

async function openConfirm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><DeclutterProblemSides orderId="o1" side="seller" /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: enDeclSell["dpr.takeBack"] }));
  await screen.findByText(enDeclSell["dpr.takeBackBody.seller"], { exact: false });
}

describe("DEC-263", () => {
  it("the no-show answer time has passed: the confirm warns of the refund and the strike", async () => {
    state.handover = { no_show_reported_at: new Date(Date.now() - 30 * 3600_000).toISOString(), no_show_answer_by: new Date(Date.now() - 3600_000).toISOString() };
    await openConfirm();
    await waitFor(() => expect(document.querySelector("[data-take-back-no-show-lapsed]")?.textContent).toBe(enDeclSell["dpr.takeBackNoShowLapsed"]));
  });

  it("time left, or no no-show report: no warning", async () => {
    state.handover = { no_show_reported_at: new Date().toISOString(), no_show_answer_by: new Date(Date.now() + 3600_000).toISOString() };
    await openConfirm();
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector("[data-take-back-no-show-lapsed]")).toBeNull();
    cleanup();
    state.handover = {};
    await openConfirm();
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector("[data-take-back-no-show-lapsed]")).toBeNull();
  });

  it("the words, in English and Spanish, no em dash", () => {
    expect(enDeclSell["dpr.takeBackNoShowLapsed"]).toMatch(/gets all their money back and you get a strike\.$/);
    expect(esDeclSell["dpr.takeBackNoShowLapsed"]).toMatch(/una falta\.$/);
    expect(enDeclSell["dpr.takeBackNoShowLapsed"] + esDeclSell["dpr.takeBackNoShowLapsed"]).not.toContain("—");
  });
});
