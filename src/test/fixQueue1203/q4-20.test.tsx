/**
 * Fix queue 12-03 (2026-12-03), Q4-20: admin screens that touch Shops (AdminShopsOrders, ShopItemsReviewCard,
 * CategorySuggestionsCard, adminNavGroups, adminRailBadges). One test per finding, each named with its id.
 * Behaviour of the SQL on a real database: src/test/pglite/shopsAdminReviewWords.pglite.mjs (3x; NEW_MIGRATION=skip red).
 *
 * @mutate src/components/admin/settings/ShopItemsReviewCard.tsx |   if (row.hold_reason === "recent_rejection" \|\| row.owner_last_rejected_at) return "30-day check after a rejection"; |   if (row.hold_reason === "recent_rejection") return "New shop (0 of 3 approved items)";
 * @mutate src/components/admin/settings/ShopItemsReviewCard.tsx |               onClick={() => photoViewer.show(itemPhotoUrl(p), alt)} |               onClick={() => undefined}
 * @mutate src/components/admin/settings/CategorySuggestionsCard.tsx |     queryFn: async () => withoutTestRows(await fetchCategorySuggestions("pending")), |     queryFn: async () => fetchCategorySuggestions("pending"),
 * @mutate src/components/admin/AdminShopsOrders.tsx |   return p.on_hold \|\| p.status === "held_for_review" \|\| (p.status === "failed" && p.attempts >= 3); |   return true;
 * @mutate src/components/admin/adminRailBadges.ts |   if (id === "shops" && (openQueues.shops ?? 0) > 0) return openQueues.shops; |
 * @mutate supabase/migrations/20261206202741_shops_my_strikes_notes_and_strike_links.sql |        AND k.removed_at IS NULL AND k.expires_at > now()) THEN |        AND false) THEN
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn());
const storageFrom = vi.hoisted(() => vi.fn(() => ({
  getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.example/${path}` } }),
  createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://signed.example/${path}` }, error: null }),
})));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc, functions: { invoke: vi.fn() }, from: vi.fn(() => ({ select: async () => ({ data: [], error: null }) })), storage: { from: storageFrom } },
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "admin1" }, profile: {}, isLoading: false }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, description, children }: { open: boolean; title: string; description?: ReactNode; children?: ReactNode }) =>
    (open ? <div role="dialog" aria-label={title}><p>{description}</p>{children}</div> : null),
}));

import AdminShopsOrders from "@/components/admin/AdminShopsOrders";
import { ShopItemsReviewCard } from "@/components/admin/settings/ShopItemsReviewCard";
import { CategorySuggestionsCard } from "@/components/admin/settings/CategorySuggestionsCard";
import { adminNavGroups } from "@/components/admin/adminNavGroups";
import { adminBadgeFor, ADMIN_QUEUE_IDS } from "@/components/admin/adminRailBadges";

const DEFS = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const item = (over: Record<string, unknown>) => ({
  item_id: "i1", shop_id: "s1", shop_name: "Fig Shop", owner_id: "o1", kind: "craft", subtype: "x", title: "Fig jam",
  description: "", price_cents: 1200, submitted_at: "2026-12-01T00:00:00.123456+00:00", ai_checked_at: "2026-12-01T00:00:00Z",
  ai_flag_reason: null, text_flag_reason: null, approved_items: 0, photo_paths: [], owner_last_rejected_at: null,
  owner_last_rejection_note: null, is_seed: false, hold_reason: null, ...over,
});

const QUEUE = {
  problems: [],
  refunds: [],
  payouts: [
    { payout_id: "p1", order_id: "o1", seller_id: "s1", shop_name: "On Its Way", amount_cents: 2000, status: "pending", attempts: 0,
      last_error: null, on_hold: false, hold_reason: null, is_seed: false },
    { payout_id: "p1b", order_id: "o1b", seller_id: "s1", shop_name: "Retrying", amount_cents: 2000, status: "failed", attempts: 1,
      last_error: null, on_hold: false, hold_reason: null, is_seed: false },
    { payout_id: "p2", order_id: "o2", seller_id: null, shop_name: "Review Shop", amount_cents: 900, status: "held_for_review", attempts: 0,
      last_error: null, review_reason: "refunded_by_hand: re_abc", on_hold: false, hold_reason: null, is_seed: false },
    { payout_id: "p3", order_id: "o3", seller_id: "s3", shop_name: "Gave Up", amount_cents: 700, status: "failed", attempts: 12,
      last_error: "x", on_hold: false, hold_reason: null, is_seed: false },
  ],
  strikes: [],
};
const PROBLEM = { order_id: "op", seller_id: "s9", shop_name: "Bayou Bakes", ready_date: "2026-12-01", total_cents: 2000, card_fee_cents: 90,
  handover_mode: "in_person", problem_at: "2026-12-02T15:00:00Z", problem_note: "Nobody was there", ready_at: null, is_seed: false };

let pending: Record<string, unknown>[] = [];
let suggestions: Record<string, unknown>[] = [];
let queue: Record<string, unknown> = QUEUE;
beforeEach(() => {
  vi.clearAllMocks();
  pending = [];
  suggestions = [];
  queue = QUEUE;
  rpc.mockImplementation(async (name: string) => {
    if (name === "shops_admin_pending_items") return { data: pending, error: null };
    if (name === "admin_list_category_suggestions") return { data: suggestions, error: null };
    if (name === "shops_admin_queue") return { data: queue, error: null };
    if (name === "shops_admin_paperwork") return { data: { permits: [], registrations: [] }, error: null };
    return { data: null, error: null };
  });
});
function renderIt(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}

describe("Q4-20: admin screens that touch Shops", () => {
  it("SHO-446: a held item names its real reason, never the retired 'first 3 items' hold", async () => {
    pending = [
      item({ item_id: "a", title: "Recent", hold_reason: "recent_rejection", owner_last_rejected_at: "2026-11-28T00:00:00Z" }),
      item({ item_id: "b", title: "Resent", hold_reason: "resent_after_rejection" }),
      item({ item_id: "c", title: "Flagged", hold_reason: "ai_flag", ai_flag_reason: "Looks like a knife" }),
    ];
    renderIt(<ShopItemsReviewCard />);
    expect(await screen.findByText(/30-day check after a rejection/)).toBeTruthy();
    expect(screen.getByText(/Sent again after it was turned down/)).toBeTruthy();
    expect(screen.getByText(/Photo check flagged it: Looks like a knife/)).toBeTruthy();
    expect(screen.queryByText(/of 3 approved items/)).toBeNull();
    expect(screen.getByText("Items the photo or word check flagged, and new items from a seller in their 30-day check.")).toBeTruthy();
    expect(screen.queryByText(/first 3 items/)).toBeNull();
    // The server sends the reason, from the same CASE shops_publish_item holds on.
    const q = flat("shops_admin_pending_items");
    expect(q.length).toBeGreaterThan(800);
    expect(q).toContain("is_seed boolean, hold_reason text)");
    expect(q).toContain("WHEN p.admin_rejected_at IS NOT NULL THEN 'resent_after_rejection'");
    expect(q).toContain("WHEN rj.created_at IS NOT NULL THEN 'recent_rejection'");
  });

  it("SHO-458: each review photo is big enough to judge, has words, loads lazily and opens full size", async () => {
    pending = [item({ photo_paths: ["a.jpg", "b.jpg"], hold_reason: "ai_flag", ai_flag_reason: "x" })];
    renderIt(<ShopItemsReviewCard />);
    const open = await screen.findByRole("button", { name: 'Open photo 2 of 2 for "Fig jam"' });
    const img = within(open).getByRole("img") as HTMLImageElement;
    expect(img.alt).toBe('Photo 2 of 2 for "Fig jam"');
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.className).toContain("h-32 w-32");
    expect(img.className).not.toContain("h-20");
    fireEvent.click(open);
    // The app's own viewer opens on that photo.
    const shown = await screen.findAllByRole("img", { name: 'Photo 2 of 2 for "Fig jam"' });
    expect(shown.length).toBeGreaterThan(1);
  });

  it("SHO-451: a test account's category suggestion never shows on the owner's card", async () => {
    suggestions = [
      { id: "1", area: "shops", suggestion: "Candles", status: "pending", created_at: "2026-12-01T00:00:00Z", suggester_name: "Real Person",
        same_count: 1, reviewed_at: null, admin_note: null, is_seed: false },
      { id: "2", area: "shops", suggestion: "Test category", status: "pending", created_at: "2026-12-01T00:00:00Z", suggester_name: "Test Account",
        same_count: 1, reviewed_at: null, admin_note: null, is_seed: true },
    ];
    renderIt(<CategorySuggestionsCard />);
    expect(await screen.findByText("Candles")).toBeTruthy();
    expect(screen.queryByText("Test category")).toBeNull();
    expect(screen.queryByText(/Test Account/)).toBeNull();
    const q = flat("admin_list_category_suggestions");
    expect(q.length).toBeGreaterThan(400);
    expect(q).toContain("admin_note text, is_seed boolean)");
    expect(q).toContain("COALESCE(public.is_test_subject(s.user_id), false)");
  });

  it("SHO-455: one order gives a member one strike, and Strike the shop says so", async () => {
    const g = flat("shop_give_strike");
    expect(g.length).toBeGreaterThan(400);
    expect(g).toContain("IF p_order IS NOT NULL AND EXISTS ( SELECT 1 FROM public.shop_strikes k WHERE k.order_id = p_order AND k.user_id = p_user AND k.removed_at IS NULL AND k.expires_at > now()) THEN RETURN NULL;");
    // The check runs before the insert, so a second reason never writes a row or a notice.
    expect(g.indexOf("k.removed_at IS NULL")).toBeLessThan(g.indexOf("INSERT INTO public.shop_strikes"));
    queue = { ...QUEUE, problems: [PROBLEM] };
    renderIt(<AdminShopsOrders />);
    fireEvent.click(await screen.findByRole("button", { name: "Strike the shop" }));
    const dialog = screen.getByRole("dialog", { name: "Give a Shops strike?" });
    expect(dialog.textContent).toContain("Refunding as \"The shop's fault\" already gives this strike. Use this only if you're paying the shop.");
  });

  it("SHO-456: payouts that need a person are split from ones on their way, and Held for review is a real link", async () => {
    renderIt(<AdminShopsOrders />);
    const rows = await screen.findAllByTestId("admin-shops-payout");
    expect(rows.map((r) => r.textContent ?? "").map((t) => t.split(" · ")[0])).toEqual(["Review Shop", "Gave Up"]);
    expect(screen.getByTestId("admin-shops-payouts-on-their-way").textContent).toBe("2 payouts on their way (nothing to do).");
    const links = screen.getAllByRole("link", { name: "Payout batches > Held for review" });
    expect(links).toHaveLength(2);
    for (const l of links) expect(l.getAttribute("href")).toBe("/admin?view=payouts#held-for-review");
    expect(screen.queryByText(/Payouts held for review/)).toBeNull();
    expect(screen.getByText("Refunds we started that Stripe hasn't finished. We try again every 10 minutes, so most clear on their own. Act only on one that keeps failing or is held for review. After 12 tries, settle it in Payout batches > Held for review.")).toBeTruthy();
    // The link's target exists: the Held for review card carries that id.
    expect(src("src/components/admin/adminPayoutBatches/HeldForReview.tsx")).toContain("<AdminCard id={HELD_FOR_REVIEW_ID}>");
    expect(src("src/components/admin/adminPayoutBatches/heldReason.ts")).toContain('export const HELD_FOR_REVIEW_ID = "held-for-review";');
  });

  it("SHO-459: one Shops queue under Queues, named Shops, with a live count and the cards in order", async () => {
    const queues = adminNavGroups.find((g) => g.title === "Queues")?.items ?? [];
    const ids = queues.map((i) => i.id);
    expect(ids.indexOf("shops")).toBe(ids.indexOf("declutter") + 1);
    expect(queues.find((i) => i.id === "shops")?.label).toBe("Shops");
    expect(adminNavGroups.find((g) => g.title === "Revenue")?.items.map((i) => i.id)).not.toContain("shops");
    expect(src("src/pages/admin/Admin.tsx")).toMatch(/\n\s*shops: "Shops",\n/);
    expect((ADMIN_QUEUE_IDS as readonly string[]).includes("shops")).toBe(true);
    expect(adminBadgeFor("shops", {}, { shops: 4 })).toBe(4);
    expect(adminBadgeFor("shops", { shops: 9 }, { shops: 0 })).toBeUndefined();
    renderIt(<AdminShopsOrders />);
    expect((await screen.findByTestId("admin-shops-intro")).textContent).toBe(
      "Everything in Shops that waits on a person. Reports about shops, items and reviews are in Reports.");
    const titles = [...document.querySelectorAll("section h2, section h3")].map((h) => h.textContent ?? "");
    const order = ["Problems", "Items waiting for a check", "Payouts that need you", "Refunds not finished", "Active Shops strikes", "Record a refund made in Stripe"]
      .map((t) => titles.indexOf(t));
    expect(order.every((n) => n >= 0), JSON.stringify(titles)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
