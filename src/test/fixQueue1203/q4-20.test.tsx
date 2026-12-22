/**
 * Fix queue 12-03 (2026-12-03), Q4-20: admin screens that touch Shops (AdminShopsOrders, ShopItemsReviewCard,
 * CategorySuggestionsCard, adminNavGroups, adminRailBadges). One test per finding, each named with its id.
 * Behaviour of the SQL on a real database: src/test/pglite/shopsAdminReviewWords.pglite.mjs (3x; NEW_MIGRATION=skip red).
 *
 * @mutate src/components/admin/settings/ShopItemsReviewCard.tsx |   if (row.hold_reason === "recent_rejection" \|\| row.owner_last_rejected_at) return "30-day check after a rejection"; |   if (row.hold_reason === "recent_rejection") return "New shop (0 of 3 approved items)";
 * @mutate src/components/admin/settings/ShopItemsReviewCard.tsx |               onClick={() => photoViewer.show(itemPhotoUrl(p), alt)} |               onClick={() => undefined}
 * @mutate src/components/admin/settings/CategorySuggestionsCard.tsx |     queryFn: async () => withoutTestRows(await fetchCategorySuggestions("pending")), |     queryFn: async () => fetchCategorySuggestions("pending"),
 * @mutate src/components/admin/shopsQueueNeeds.ts |   return p.on_hold \|\| p.status === "held_for_review" \|\| (p.status === "failed" && p.attempts >= 3); |   return true;
 * @mutate src/components/admin/adminRailBadges.ts |   if (id === "shops" && (openQueues.shops ?? 0) > 0) return openQueues.shops; |
 * @mutate supabase/migrations/20261217022211_shops_strike_notice_cant_order_or_sell.sql |        AND k.removed_at IS NULL AND k.expires_at > now()) THEN |        AND false) THEN
 * @mutate supabase/migrations/20261208005306_shops_admin_queue_links_refunds_files.sql |       'A shop sent a permit for you to check.', '/admin?view=shops'); |       'A shop sent a permit for you to check.', '/admin');
 * @mutate supabase/migrations/20261217022307_shops_admin_queue_test_subjects.sql |        WHERE r.status IN ('pending', 'failed', 'held_for_review') |        WHERE r.status <> 'succeeded'
 * @mutate src/components/admin/adminShopsOrdersWords.ts |   if (p.problem_source === "no_confirm_60d") return { lead: "Opened by the app: nobody confirmed this order for 60 days.", quote: null }; |   if (p.problem_source === "no_confirm_60d") return { lead: "", quote: p.problem_note };
 * @mutate src/components/admin/settings/ShopItemsReviewCard.tsx |       <ItemOptions row={row} /> |
 * @mutate src/components/admin/AdminShopsProblemFiles.tsx |   if (list.length === 0) return null; |   return null;
 * @mutate supabase/migrations/20261208005306_shops_admin_queue_links_refunds_files.sql | OR p_amount_cents > o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END) THEN | OR p_amount_cents > o.total_cents THEN
 * @mutate supabase/migrations/20261208005306_shops_admin_queue_links_refunds_files.sql |        AND (p_status <> 'approved' OR s.added_at IS NULL) | 
 * Second proof (Q4-20 part 2): src/test/pglite/shopsAdminQueueQ420.pglite.mjs (3x; NEW_MIGRATION=skip red).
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
import { newestTriggerText } from "../helpers/migrationTriggers";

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
const download = vi.hoisted(() => ({ url: vi.fn(async (id: string) => `https://signed.example/${id}`), open: vi.fn(async () => undefined) }));
vi.mock("@/lib/shops/digitalFiles", () => ({ digitalDownloadUrl: download.url, openDigitalDownload: download.open }));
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
  rpc.mockImplementation(async (name: string, args?: Record<string, unknown>) => {
    if (name === "shops_admin_pending_items") return { data: pending, error: null };
    if (name === "admin_list_category_suggestions") return { data: suggestions.filter((s) => s.status === (args?.p_status ?? "pending")), error: null };
    if (name === "admin_mark_category_suggestion_added") return { data: 1, error: null };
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
    // 20261208005306 (SHO-117) added option_names and variants after hold_reason.
    expect(q).toContain("is_seed boolean, hold_reason text, option_names text[], variants jsonb)");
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
    expect(src("src/components/admin/adminPayoutBatches/HeldForReview.tsx")).toContain("<AdminCard id={HELD_FOR_REVIEW_ID} ");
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

  it("SHO-449: every Shops admin notice opens the Shops queue, and a permit or number sent tells admins", () => {
    for (const fn of ["shops_report_not_received", "shop_helpr_answer_no_show", "shops_report_digital_problem", "shop_handover_sweep"]) {
      const d = flat(fn);
      expect(d.length, fn).toBeGreaterThan(1000);
      expect(d, fn).toContain("'/admin?view=shops')");
      expect(d, fn).not.toContain("'/admin')");
    }
    const permit = flat("shop_permit_sent_tell_admins");
    expect(permit).toContain("'Shops permit to check', 'A shop sent a permit for you to check.', '/admin?view=shops')");
    expect(permit).toContain("IF NEW.is_seed OR public.is_test_subject(NEW.owner_id)");
    const sos = flat("shop_sos_number_sent_tell_admins");
    expect(sos).toContain("IF TG_OP = 'UPDATE' AND NEW.sos_number IS NOT DISTINCT FROM OLD.sos_number THEN RETURN NEW;");
    expect(sos).toContain("'/admin?view=shops')");
    // The newest CREATE TRIGGER of each (the file that added them, 20261208005306, also restated
    // shops_report_digital_problem, which a later migration has restated again).
    const migs = resolve(__dirname, "../../../supabase/migrations");
    expect(newestTriggerText(migs, "trg_shop_permit_sent_tell_admins")).toContain("AFTER INSERT OR UPDATE OF document_path, status ON public.shop_permits");
    expect(newestTriggerText(migs, "trg_shop_sos_number_sent_tell_admins")).toContain("AFTER INSERT OR UPDATE OF sos_number ON public.shops");
  });

  it("SHO-372: an admin opens a download problem's file, logged", async () => {
    const d = flat("shop_digital_download_path");
    // SHO-477 (20261222200305): a sold file the shop removed is looked up first; nothing opens for an admin before the log row.
    expect(d).toMatch(/IF public\.has_role\(p_user, 'admin'\) THEN IF f\.id IS NULL THEN SELECT \* INTO d FROM public\.shop_order_digital_files x (?:(?!storage_path',).)*? INSERT INTO public\.admin_audit_log/);
    expect(d).toContain("'shop_digital_file_opened'");
    expect(flat("shops_admin_queue")).toContain("'file_id', f.id, 'file_name', f.file_name");
    queue = { ...QUEUE, problems: [{ ...PROBLEM, is_digital: true, problem_source: "download", problem_note: "The file is broken or will not open: blank page",
      files: [{ file_id: "f1", file_name: "pattern.pdf" }] }] };
    renderIt(<AdminShopsOrders />);
    fireEvent.click(await screen.findByRole("button", { name: "Open the file" }));
    await vi.waitFor(() => expect(download.open).toHaveBeenCalledWith("https://signed.example/f1"));
    expect(download.url).toHaveBeenCalledWith("f1");
  });

  it("SHO-448: a hand refund may be the whole charge, the setup fee included", () => {
    const a = flat("shops_admin_record_hand_refund");
    expect(a).toContain("OR p_amount_cents > o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END) THEN");
    expect(a).not.toContain("p_amount_cents > o.total_cents THEN");
    const r = flat("shop_record_hand_refund");
    expect(r).toContain("v_full := v_covered >= o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END) - COALESCE(o.gift_cents, 0);");
  });

  it("SHO-447: Refunds not finished lists only open refunds, with names and a next step in words", async () => {
    const qd = flat("shops_admin_queue");
    expect(qd).toContain("WHERE r.status IN ('pending', 'failed', 'held_for_review') ORDER BY r.created_at LIMIT 200) x)");
    expect(qd).not.toContain("r.status <> 'succeeded'");
    queue = { ...QUEUE, refunds: [
      { refund_id: "r1", order_id: "o1", reason: "problem_no_fault", refund_cents: 1000, status: "failed", attempts: 2, last_error: null,
        created_at: "2026-12-01T00:00:00Z", next_attempt_at: null, shop_name: "Bayou Bakes", buyer_name: "Tom Hebert", is_seed: false },
      { refund_id: "r2", order_id: "o2", reason: "shop_cancelled", refund_cents: 500, status: "failed", attempts: 12, last_error: null,
        created_at: "2026-12-01T00:00:00Z", shop_name: "Bayou Bakes", buyer_name: "Ann Lee", is_seed: false },
      { refund_id: "r3", order_id: "o3", reason: "problem_shop_fault", refund_cents: 700, status: "held_for_review", attempts: 0, last_error: null,
        created_at: "2026-12-01T00:00:00Z", shop_name: "Fig Shop", buyer_name: null, is_seed: false },
    ] };
    renderIt(<AdminShopsOrders />);
    const rows = await screen.findAllByTestId("admin-shops-refund");
    expect(rows[0].textContent).toContain("Bayou Bakes · Tom Hebert · $10.00 · Nobody's fault");
    expect(rows[0].textContent).toContain("Stripe hasn't confirmed it; tried 2 times.");
    expect(rows[1].textContent).toContain("Stopped: refund it in Stripe, then use Record a refund made in Stripe below.");
    expect(rows[2].textContent).toContain("Fig Shop · a member with no name");
    expect(within(rows[2]).getByRole("link", { name: "Payout batches > Held for review" }).getAttribute("href")).toBe("/admin?view=payouts#held-for-review");
    for (const r of rows) expect(r.textContent).not.toMatch(/held_for_review|problem_|\(\d+ tries\)/);
  });

  it("SHO-453: each problem says who opened it and quotes only a person's words", async () => {
    expect(flat("shops_admin_queue")).toContain("ELSE 'buyer' END AS problem_source");
    const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
    queue = { ...QUEUE, problems: [
      { ...PROBLEM, order_id: "a", problem_at: at, problem_source: "buyer", problem_note: "Nobody was there" },
      { ...PROBLEM, order_id: "b", problem_at: at, problem_source: "helpr_answer", problem_note: "The Helpr answers the shop's \"didn't come\" report: I waited 20 minutes" },
      { ...PROBLEM, order_id: "c", problem_at: at, problem_source: "no_confirm_60d",
        problem_note: "Nobody has said anything about this handover for 60 days, so the money is still held." },
    ] };
    renderIt(<AdminShopsOrders />);
    const lines = (await screen.findAllByTestId("admin-shops-problem-source")).map((e) => e.textContent ?? "");
    expect(lines[0]).toMatch(/^The buyer reported .+: "Nobody was there"$/);
    expect(lines[1]).toMatch(/^A Helpr answered the shop's "didn't come" report .+: "I waited 20 minutes"$/);
    expect(lines[2]).toBe("Opened by the app: nobody confirmed this order for 60 days.");
    expect(screen.queryByText(/"Nobody has said anything/)).toBeNull();
    expect(screen.getAllByTestId("admin-shops-problem")[0].textContent).toContain("· waiting 3 days");
    expect(screen.getByText("A buyer's report, a Helpr's answer to a shop, a download that doesn't work, or 60 days with no word. The shop's payout waits for you.")).toBeTruthy();
  });

  it("SHO-117: the review card shows option lists and prices, and an option change moves submitted_at", async () => {
    const pq = flat("shops_admin_pending_items");
    expect(pq).toContain("hold_reason text, option_names text[], variants jsonb)");
    const v = flat("shops_set_item_variants");
    expect(v).toContain("IF v_item.status = 'pending_review' AND v_old_seen IS DISTINCT FROM");
    expect(v).toContain("UPDATE public.shop_items SET submitted_at = now() WHERE id = v_item.id AND status = 'pending_review';");
    pending = [item({ hold_reason: "text_flag", text_flag_reason: "banned word", option_names: ["Size"],
      variants: [{ values: ["Small"], price_cents: 1500 }, { values: ["Large"], price_cents: 1800 }] })];
    renderIt(<ShopItemsReviewCard />);
    const box = await screen.findByTestId("shop-item-review-options");
    expect(box.textContent).toContain("Options: Size");
    expect(within(box).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Small · $15", "Large · $18"]);
  });

  it("SHO-457: approve and decline tell the member, and approved ones wait under Approved, not added yet", async () => {
    const r = flat("admin_review_category_suggestion");
    expect(r).toContain("Thanks for your idea. We''re adding \"%s\" to %s categories in an upcoming update.");
    expect(r).toContain("Thanks for suggesting \"%s\". We''re not adding it right now.");
    expect(r).toContain("NOT COALESCE(public.is_test_subject(s.user_id), false)");
    expect(flat("admin_list_category_suggestions")).toContain("AND (p_status <> 'approved' OR s.added_at IS NULL)");
    suggestions = [
      { id: "1", area: "shops", suggestion: "Candles", status: "approved", created_at: "2026-12-01T00:00:00Z", suggester_name: "Real Person",
        same_count: 1, reviewed_at: null, admin_note: null, is_seed: false },
      { id: "2", area: "jobs", suggestion: "Test thing", status: "approved", created_at: "2026-12-01T00:00:00Z", suggester_name: "Test Account",
        same_count: 1, reviewed_at: null, admin_note: null, is_seed: true },
    ];
    renderIt(<CategorySuggestionsCard />);
    const list = await screen.findByRole("region", { name: "Approved, not added yet" });
    expect(list.textContent).toContain("Candles · Shops");
    expect(list.textContent).not.toContain("Test thing");
    expect(screen.getByText("Categories members asked for. Approve one to put it on the list to add. The member is told either way.")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Added" }));
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_mark_category_suggestion_added", { p_id: "1" }));
    expect(src("src/components/admin/settings/CategorySuggestionsCard.tsx")).not.toContain("(Jobs or Declutter)");
  });
});

