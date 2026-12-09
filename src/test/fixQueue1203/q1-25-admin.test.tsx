/**
 * Fix queue 1203 Q1-25, SHO-255 (admin half): Admin > Shops orders' problem card shows the shop's side (its words, when
 * it said them, and its photo) beside the buyer's report, so the problem is decided from both sides. The member half and
 * the server are q1-25.test.tsx; behaviour: src/test/pglite/shopsProblemSideWithdraw.pglite.mjs.
 *
 * @mutate src/components/admin/AdminShopsOrders.tsx |         {p.shop_side_at && ( |         {false && (
 * @mutate src/components/admin/AdminShopsOrders.tsx | {p.shop_side_photo_path && <ShopHandoverPhoto | {false && <ShopHandoverPhoto
 * @mutate src/components/admin/adminShopsOrdersWords.ts |   if (p.problem_source === "helpr_cant_finish") return | if (false) return
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const rpc = vi.hoisted(() => vi.fn());
const signed = vi.hoisted(() => vi.fn(async (path: string) => ({ data: { signedUrl: `https://files.example/${path}` }, error: null })));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc, functions: { invoke: vi.fn() }, from: vi.fn(), storage: { from: () => ({ createSignedUrl: signed }) } },
}));
vi.mock("@/lib/nativeShare", () => ({ copyToClipboard: vi.fn() }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "admin1" }, profile: {}, isLoading: false }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/admin/ShopsPaperworkCard", () => ({ default: () => null }));
vi.mock("@/components/admin/settings/ShopItemsReviewCard", () => ({ ShopItemsReviewCard: () => null }));

import AdminShopsOrders from "@/components/admin/AdminShopsOrders";
import { problemSourceWords } from "@/components/admin/adminShopsOrdersWords";

const ORDER = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const SIDE_PHOTO = `5a0b5a0e-0255-4000-8000-000000000001/shops/side/${ORDER}/s.jpg`;
const problem = (over: Record<string, unknown> = {}) => ({
  order_id: ORDER, seller_id: "s1", shop_name: "Bayou Bakes", ready_date: "2026-12-09", total_cents: 2139, card_fee_cents: 92,
  handover_mode: "in_person", problem_at: "2026-12-09T15:00:00Z", problem_note: "Nobody was there", ready_at: null, is_seed: false,
  shop_id: "shop-1", buyer_name: "Tom Hebert", is_digital: false, fulfillment: "pickup", problem_source: "buyer",
  lines: [{ title: "Pralines", quantity: 2, kind: "made", at_buyer: false }], ...over,
});
let queue: Record<string, unknown> = {};

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><AdminShopsOrders /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockImplementation(async (name: string) => (name === "shops_admin_queue" ? { data: queue, error: null } : { data: null, error: null }));
});

describe("SHO-255: the admin decides a Shops problem from both sides", () => {
  it("SHO-255 the shop's side (words and photo) sits in the Shop's side column", async () => {
    queue = { problems: [problem({ shop_side_note: "I left it on the porch at 3.", shop_side_photo_path: SIDE_PHOTO, shop_side_at: "2026-12-09T18:00:00Z" })], refunds: [], payouts: [], strikes: [] };
    renderView();
    const side = await screen.findByTestId("admin-shops-shop-side");
    expect(side.textContent).toContain("The shop said (");
    expect(side.textContent).toContain("“I left it on the porch at 3.”");
    expect(await within(side).findByRole("img", { name: "The shop's photo with its side" })).toBeTruthy();
    expect(signed).toHaveBeenCalledWith(SIDE_PHOTO, 600);
  });

  it("SHO-255 a Helpr's 'can't finish' and 'the shop wasn't there' say the Helpr opened them, never the buyer", () => {
    const at = "2026-12-09T15:00:00Z";
    const cant = problemSourceWords({ problem_source: "helpr_cant_finish", problem_note: "The Helpr can't finish the delivery: it got damaged.", problem_at: at });
    expect(cant.lead).toMatch(/^The Helpr said they can't finish the delivery /);
    expect(cant.quote).toBe("The Helpr can't finish the delivery: it got damaged.");
    const noShow = problemSourceWords({ problem_source: "helpr_pickup_no_show", problem_note: "The Helpr says the shop wasn't there for the pickup at 12 Oak St (40 m from the pickup address).", problem_at: at });
    expect(noShow.lead).toMatch(/^The Helpr said the shop wasn't there for the pickup /);
    for (const w of [cant, noShow]) expect(w.lead).not.toMatch(/buyer/);
  });

  it("SHO-255 a shop that has not answered shows no side line", async () => {
    queue = { problems: [problem()], refunds: [], payouts: [], strikes: [] };
    renderView();
    await screen.findByTestId("admin-shops-problem-sides");
    expect(screen.queryByTestId("admin-shops-shop-side")).toBeNull();
  });
});
