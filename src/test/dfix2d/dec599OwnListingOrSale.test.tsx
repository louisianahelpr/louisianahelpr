/**
 * DEC-599 (Declutter deep audit 12-03): declutter_admin_review_item refuses an admin's own listing (own_listing) and
 * the problem decisions refuse a sale the admin bought or sold. The cards used to show Approve/Reject and every
 * decision button anyway, and only an error toast explained. Now the card says "This is your own listing/sale.
 * Another admin must decide it." with no buttons; anyone else's still has them.
 *
 * @mutate src/components/admin/settings/DeclutterReviewCard.tsx |   const mine = !!user?.id && user.id === row.seller_id; |   const mine = false;
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |   const mine = !!user?.id && (user.id === row.detail?.buyer_id \|\| user.id === row.detail?.seller_id); |   const mine = !!user?.id && user.id === row.detail?.seller_id;
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |       {mine ? ( |       {false ? (
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ me: "admin-1", pending: [] as unknown[], problems: [] as unknown[] }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: state.me }, isReady: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string) => ({ data: fn === "declutter_admin_pending_items" ? state.pending : [], error: null }),
    from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }), in: async () => ({ data: [], error: null }) }) }),
  },
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchOpenProblemsWithDetail: async () => state.problems,
  handoverPhotoUrl: async () => null,
}));
vi.mock("@/lib/declutter/adminProblemCase", () => ({ fetchProblemCase: async () => null, fetchProblemTalk: async () => [] }));
vi.mock("@/components/admin/settings/DeclutterShipmentFacts", () => ({ ManagerShare: () => null, ShipmentFacts: () => null, useOrderExtras: () => ({ data: {} }) }));
vi.mock("@/components/admin/settings/DeclutterProblemCase", () => ({ HelprPhoto: () => null, ProblemCaseView: () => null }));
vi.mock("@/components/admin/settings/DeclutterProblemTalk", () => ({ ProblemTalk: () => null }));
vi.mock("@/components/admin/settings/DeclutterProblemPeople", () => ({ ProblemPeople: () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { DeclutterReviewCard } from "@/components/admin/settings/DeclutterReviewCard";
import { DeclutterProblemsCard } from "@/components/admin/settings/DeclutterProblemsCard";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const listing = (seller_id: string) => ({ item_id: "i1", seller_id, title: "Oak dresser", description: "", price_cents: 4000, area_label: "Mid City", ai_checked_at: null, ai_flag_reason: null, approved_listings: 0, photo_paths: [] });
const problem = (buyer_id: string, seller_id: string) => ({
  id: "p1", order_id: "o1", reporter_side: "buyer", reason: "not_as_described", note: "Broken leg", photo_paths: [], created_at: "2026-12-10T15:00:00Z", decide_by: null,
  detail: { buyer_id, seller_id, item_titles: ["Oak dresser"], item_photo_paths: [], handover: "pickup", helpr_delivery: false, order_status: "paid" },
});

afterEach(cleanup);

describe("DEC-599: an admin's own listing or sale", () => {
  it("own listing: no Approve/Reject, says another admin must decide", async () => {
    state.pending = [listing("admin-1")];
    wrap(<DeclutterReviewCard />);
    expect(await screen.findByText("This is your own listing. Another admin must decide it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("someone else's listing keeps Approve and Reject", async () => {
    state.pending = [listing("seller-9")];
    wrap(<DeclutterReviewCard />);
    expect(await screen.findByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.queryByText(/your own listing/)).toBeNull();
  });

  it.each([["buyer", problem("admin-1", "s9")], ["seller", problem("b9", "admin-1")]])("own sale (admin is the %s): no decision buttons", async (_side, row) => {
    state.problems = [row];
    wrap(<DeclutterProblemsCard />);
    expect(await screen.findByText("This is your own sale. Another admin must decide it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refund the buyer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pay the seller" })).toBeNull();
  });

  it("someone else's sale keeps the decision buttons", async () => {
    state.problems = [problem("b9", "s9")];
    wrap(<DeclutterProblemsCard />);
    expect(await screen.findByRole("button", { name: "Refund the buyer" })).toBeTruthy();
    expect(screen.getAllByRole("button").length).toBeGreaterThan(1);
    expect(screen.queryByText(/your own sale/)).toBeNull();
  });
});
