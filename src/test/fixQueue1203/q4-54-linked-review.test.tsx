/**
 * Fix queue 12-03, packet Q4-54, review follow-up. Mounts the real Buying card (PaidOrdersSection > OrderCard >
 * BuyerOrderHead > DeclutterReviewForm) with its reads stubbed at the lib layer.
 *
 * DEC-495: the buyer's "Enjoy your item" notice (20261209213000) links to /declutter?tab=buying&order=<id>&review=1.
 * Opened while the 24-hour window to check it still runs (checkOpen), the linked card opens its Details and the review sheet
 * is up. The old link (the bare Buying tab) leaves the card folded with no review sheet.
 * FTU-1159: the folded card's "I got it" at a door pickup or meetup says it asks first; not on a porch, not on a free
 * claim, and not twice once Details is open (HandoverPanel says it there).
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |   useScrollToLinkedOrder(cardRef, linked, () => setOpen(true)); |   useScrollToLinkedOrder(cardRef, linked, () => {});
 * @mutate src/components/declutter/DeclutterReviewForm.tsx | ((side === "buyer" && reviewPromptWaiting(orderId)) \|\| linkedToReview(orderId)) | (side === "buyer" && reviewPromptWaiting(orderId))
 * @mutate src/components/declutter/BuyingOrders.tsx | {action === "I got it" && (view.facts.handover === "meetup" \|\| view.facts.handover === "pickup_home") && !view.facts.free && | {false &&
 * @mutate src/components/declutter/BuyingOrders.tsx | (view.facts.handover === "meetup" \|\| view.facts.handover === "pickup_home") && !view.facts.free | (view.facts.handover === "meetup" \|\| view.facts.handover === "pickup_home" \|\| view.facts.handover === "porch")
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const CHECK_ENDS = new Date(Date.now() + 20 * 3_600_000).toISOString();
const HANDED = new Date(Date.now() - 4 * 3_600_000).toISOString();

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })), from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u-buyer" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, loading: false }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/usePayoutChecking", () => ({ usePayoutChecking: () => false }));
vi.mock("@/components/declutter/useOpenProblems", () => ({
  useOpenProblems: () => new Map(),
  useOpenProblemsRead: () => ({ problems: new Map(), settled: true, answered: true }),
}));
vi.mock("@/components/declutter/useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ who: "Ana", name: "Ana", otherId: null, avatarUrl: null, first: "Ana" }) }));
vi.mock("@/components/declutter/DeclutterOrderTalk", () => ({ OrderTalkButton: () => null }));
vi.mock("@/components/declutter/BuyerCheckWindow", () => ({ useBuyerCheckWindow: () => CHECK_ENDS, BuyerCheckWindow: () => <p>check window</p> }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyBookings: async () => [],
  fetchMyPayouts: async () => [],
  fetchMyHandover: async () => ({ confirmed_at: HANDED, confirmed_by: "buyer" }),
  fetchOrderProblem: async () => null,
  fetchIReviewed: async () => false,
  fetchBothReviewed: async () => false,
}));

import { PaidOrdersSection } from "@/components/declutter/DeclutterHandoverViews";
import { BuyerOrderHead, type BuyerOrderView } from "@/components/declutter/BuyingOrders";
import type { CartLine } from "@/lib/declutter/api";
import type { OrderFacts } from "@/components/declutter/OrderSteps";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";

const ORDER = "0a000000-0000-4000-8000-0000000000a1";
const LINE: CartLine = {
  line_id: "l1", item_id: "i1", item_title: "Oak chair", my_side: "buyer", seller_id: "u-seller", price_cents: 2000, status: "paid",
  checkout_by: "2026-12-08", order_id: ORDER, order_status: "handed_over", handover: "meetup", premium_cents: null, total_cents: 2000, porch_ok: false,
};
const view = (facts: Partial<OrderFacts>, action: string | null): BuyerOrderView => ({
  orderId: ORDER, bucket: facts.done ? "done" : "needs_you", action, money: "You paid $20.",
  next: { who: "info", text: "Done." }, facts: { handover: "meetup", side: "buyer", booked: true, ...facts } as OrderFacts,
});

function mount(url: string, node: ReactNode) {
  window.history.replaceState(null, "", url);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[url]}><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}
const sheet = () => document.querySelector("[data-review-sheet]");

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

describe("Q4-54 review follow-up", () => {
  it("DEC-495: the Enjoy-your-item link opens the linked card with the review sheet up while the check window still runs", async () => {
    const views = new Map([[ORDER, view({ done: true, checkOpen: true, pickedUp: true }, null)]]);
    mount(`/declutter?tab=buying&order=${ORDER}&review=1`, <PaidOrdersSection cart={[LINE]} views={views} />);
    await waitFor(() => expect(sheet()).toBeTruthy());
    expect(screen.getByText("How was buying from Ana?")).toBeInTheDocument();
    // The card's Details are open (the review form lives in the folded body).
    expect(document.querySelector("[data-order-body]")).toBeTruthy();
  });

  it("DEC-495: the old link (the bare Buying tab) left the card folded with no review sheet", async () => {
    const views = new Map([[ORDER, view({ done: true, checkOpen: true, pickedUp: true }, null)]]);
    mount("/declutter?tab=buying", <PaidOrdersSection cart={[LINE]} views={views} />);
    await screen.findByText("Oak chair");
    await new Promise((r) => setTimeout(r, 30));
    expect(sheet()).toBeNull();
    expect(document.querySelector("[data-order-body]")).toBeNull();
  });

  it("FTU-1159: the folded head's I got it at a door pickup or meetup says it asks first; not at a porch, a free claim or with Details open", () => {
    const words = enDeclBuy["dho.gotItAsks"];
    const head = (facts: Partial<OrderFacts>, open = false) =>
      mount("/declutter?tab=buying", <BuyerOrderHead view={view({ gotItOpen: true, ...facts }, "I got it")} open={open} onOpen={() => {}} onClose={() => {}} />);
    for (const handover of ["pickup_home", "meetup"] as const) {
      const r = head({ handover });
      expect(screen.getByRole("button", { name: "I got it" })).toBeInTheDocument();
      expect(screen.getByText(words)).toBeInTheDocument();
      r.unmount();
    }
    for (const facts of [{ handover: "porch" as const }, { handover: "meetup" as const, free: true }]) {
      const r = head(facts);
      expect(screen.getByRole("button", { name: "I got it" })).toBeInTheDocument();
      expect(screen.queryByText(words)).toBeNull();
      r.unmount();
    }
    head({ handover: "meetup" }, true);
    expect(screen.queryByText(words)).toBeNull();
  });
});
