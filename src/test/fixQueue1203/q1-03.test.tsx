/**
 * Fix queue 12-03, packet Q1-03 (Declutter: Helpr add-ons, manager mode and moving sale). One test per finding,
 * each named by its id.
 *
 * Behaviour in real Postgres:
 *   src/test/pglite/payoutSetupCountsManagerShare.pglite.mjs  (DEC-273: 9 PASS applied 3x; 2 FAIL on the body before)
 *   src/test/pglite/listedForMeShowsTheListing.pglite.mjs     (DEC-522: 8 PASS applied 3x; 6 FAIL on the body before)
 *   src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs    (DEC-274: 12 PASS applied 3x; 7 FAIL on the bodies before)
 *   src/test/pglite/haulAwayPutsBackWithOnePhoto.pglite.mjs   (DEC-518: 7 PASS applied 3x; 4 FAIL on the bodies before)
 *
 * @mutate supabase/migrations/20261203155736_haul_away_puts_back_with_one_photo.sql |         IF v_photos BETWEEN 1 AND 12 THEN |         IF v_photos BETWEEN 3 AND 12 THEN
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | disabled={pick.isPending} onClick={() => setPicking(r)}> | disabled={pick.isPending} onClick={() => pick.mutate(r)}>
 * @mutate src/components/declutter/ManagerPanel.tsx | if (picked && anyPart && valueOk) setConfirming(true); | if (picked && anyPart && valueOk) send.mutate();
 * @mutate src/components/declutter/ManagerPanel.tsx |   if (block === "needs_hire") return null;\n |
 * @mutate src/components/declutter/DeclutterDonate.tsx | onClick={() => void save()} data-donation-save=""> | onClick={() => window.print()} data-donation-save="">
 * @mutate src/components/declutter/ListedForYouCard.tsx |       await times.saveIfNeeded();\n |
 * @mutate src/components/declutter/ListedForYouCard.tsx | <Link to={`/declutter/item/${r.item_id}?preview=buyer`} | <Link to={`/declutter/item/${r.item_id}`}
 * @mutate supabase/migrations/20261203155413_declutter_payout_gave_up_is_held.sql | UPDATE public.declutter_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END, | UPDATE public.declutter_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' ELSE 'failed' END,
 * @mutate supabase/migrations/20261203155413_declutter_payout_gave_up_is_held.sql | UPDATE public.declutter_manager_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END, | UPDATE public.declutter_manager_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' ELSE 'failed' END,
 * @mutate src/components/admin/adminPayoutBatches/heldReason.ts |   if (m[1] === "gave_up" && /charge is not whole/.test(detail)) { |   if (false) {
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {payout.status === "failed" && (payout.attempts ?? 0) < PAYOUT_TRIES && <FailedPayoutLink />} | {payout.status === "failed" && <FailedPayoutLink />}
 * @mutate src/components/declutter/ManagerPanel.tsx | const OFFERED_PARTS: ManagerPart[] = ["list", "offers", "messages"]; | const OFFERED_PARTS: ManagerPart[] = ["list", "prices", "offers", "messages", "pickups"];
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { newestFunction } from "@/test/helpers/parityReaders";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const st = vi.hoisted(() => ({
  calls: [] as string[],
  picked: [] as string[],
  freeRows: [] as unknown[],
  windows: [] as { weekday: number; starts_local: string; ends_local: string }[],
  savedWindows: [] as unknown[],
  listed: [] as unknown[],
  approveOut: [] as unknown[],
  donations: [] as unknown[],
  shared: [] as { fileName: string; blob: Blob }[],
  block: null as null | "paused" | "needs_hire",
  prompt: "none" as "none" | "setup",
  grants: [] as unknown[],
  hits: [] as { user_id: string; full_name: string; avatar_url: string | null }[],
  offered: [] as unknown[],
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchFreeRequestsForItem: vi.fn(async () => st.freeRows),
  pickFreeRequest: vi.fn(async (id: string) => { st.picked.push(id); return { ok: true }; }),
  fetchMyPickupWindows: vi.fn(async () => st.windows),
  setPickupWindows: vi.fn(async (ws: unknown[]) => { st.calls.push("setPickupWindows"); st.savedWindows = ws; }),
  requestAiCheckWithRetry: vi.fn(async () => {}),
}));
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/listForSeller")>()),
  fetchListedForMe: vi.fn(async () => st.listed),
  approveListedForMe: vi.fn(async () => { st.calls.push("approve"); return st.approveOut; }),
  declineListedForMe: vi.fn(async () => {}),
}));
vi.mock("@/lib/declutter/donate", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/donate")>()),
  fetchMyDonations: vi.fn(async () => st.donations),
}));
vi.mock("@/lib/nativeShare", async (orig) => ({
  ...(await orig<typeof import("@/lib/nativeShare")>()),
  shareFileNative: vi.fn(async (f: { fileName: string; blob: Blob }) => { st.shared.push(f); return "downloaded"; }),
}));
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: st.prompt }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => st.block, usePayoutSetupPaused: () => st.block === "paused" }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/managerMode")>()),
  useMyManagerGrants: () => ({ data: st.grants }),
  useOrderManagerShares: () => ({ data: [] }),
  searchMembers: async (q: string) => (q.trim().length >= 2 ? st.hits : []),
  offerToManage: async (...a: unknown[]) => { st.offered.push(a); return "g9"; },
  fetchManagedOverview: async () => ({ grant_id: "g1", seller_first_name: "Kaci", parts: {}, items: [], offers: [], questions: [], orders: [] }),
}));

import { FreeRequestsForGiver } from "@/components/declutter/DeclutterFreeClaim";
import ManagerPanel from "@/components/declutter/ManagerPanel";
import { DonationReceipts } from "@/components/declutter/DeclutterDonate";
import { ListedForYouCard } from "@/components/declutter/ListedForYouCard";
import { donationReceiptLines } from "@/lib/declutter/donationReceiptsDocument";
import { heldReasonWords } from "@/components/admin/adminPayoutBatches/heldReason";

function mount(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{ui}</QueryClientProvider></MemoryRouter>);
}

const flat = (fn: string) => blankSqlComments(newestFunction(fn).body ?? "").replace(/\s+/g, " ");

beforeEach(() => {
  st.calls = []; st.picked = []; st.freeRows = []; st.windows = []; st.savedWindows = []; st.listed = []; st.approveOut = [];
  st.donations = []; st.shared = []; st.block = null; st.prompt = "none"; st.grants = []; st.offered = [];
  st.hits = [{ user_id: "d1", full_name: "Dana Rivers", avatar_url: null }, { user_id: "d2", full_name: "Dana Rivers", avatar_url: null }];
});

describe("Q1-03", () => {
  it("DEC-382: Pick asks first (who, when, everyone else turned away); nothing is given away until Give it to", async () => {
    const at = new Date(Date.now() + 26 * 3600e3).toISOString();
    st.freeRows = [{ request_id: "r1", requester_id: "u1", display_name: "Ann G.", avg_rating: null, review_count: 0, created_at: "2026-11-01T10:00:00Z", pickup_at: at }];
    mount(<FreeRequestsForGiver item={{ id: "i1" } as never} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }));
    const sheet = await screen.findByRole("dialog");
    expect(st.picked).toEqual([]);
    expect(within(sheet).getByText("Give it to Ann G.?")).toBeTruthy();
    expect(sheet.textContent).toMatch(/Everyone else who asked is told it went to someone else/);
    fireEvent.click(within(sheet).getByRole("button", { name: "Not yet" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(st.picked).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Give it to Ann G." }));
    await waitFor(() => expect(st.picked).toEqual(["r1"]));
  });

  it("DEC-524: each member hit shows a photo, and the offer waits for a second look with the photo", async () => {
    mount(<ManagerPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Ask someone" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search by name" }), { target: { value: "Da" } });
    const hits = await screen.findAllByRole("button", { name: "Dana R." });
    expect(hits.length).toBe(2);
    for (const h of hits) expect(h.querySelector("[data-member-hit-photo]")).not.toBeNull();
    fireEvent.click(hits[1]);
    expect(document.querySelector("[data-manager-picked-photo]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    const sheet = await screen.findByRole("dialog");
    expect(st.offered).toEqual([]);
    expect(within(sheet).getByText("Ask Dana R. to help?")).toBeTruthy();
    expect(sheet.querySelector("[data-manager-confirm-who='d2'] [data-manager-confirm-photo]")).not.toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect((st.offered[0] as unknown[])[0]).toBe("d2"));
  });

  it("DEC-273: a manager owed a share may set up payouts (server), and the button shows only then (app)", () => {
    // Server: the newest payout_setup_hire_allowed counts a manager payout row and a share of a paid, non-free sale.
    const fn = newestFunction("payout_setup_hire_allowed");
    expect(fn.file).toContain("20261203154639_payout_setup_counts_manager_share.sql");
    const body = flat("payout_setup_hire_allowed");
    expect(body).toContain("EXISTS (SELECT 1 FROM public.declutter_manager_payouts mp WHERE mp.manager_id = p_user_id)");
    expect(body).toMatch(/declutter_order_manager_shares s JOIN public\.declutter_orders o ON o\.id = s\.order_id WHERE s\.manager_id = p_user_id AND o\.status IN \('paid', 'handed_over'\) AND o\.paid_with <> 'free'/);
    // App: an active manager the server would refuse (needs_hire) sees no "Set up payouts" button.
    st.grants = [{ id: "g1", role: "manager", seller_id: "k1", manager_id: "d1", seller_first_name: "Kaci", manager_first_name: "Dana", status: "active",
      share_type: "percent", share_pct: 20, share_cents: null, can_list: true, can_prices: false, can_offers: false, can_messages: true, can_pickups: false,
      created_at: "", responded_at: null, ended_at: null }];
    st.prompt = "setup";
    st.block = "needs_hire";
    const { unmount } = mount(<ManagerPanel />);
    expect(screen.queryByRole("link", { name: "Set up payouts" })).toBeNull();
    expect(screen.queryByText(/once you're hired/)).toBeNull();
    unmount();
    st.block = null;
    mount(<ManagerPanel />);
    expect(screen.getByRole("link", { name: "Set up payouts" }).getAttribute("href")).toBe("/profile?tab=payment");
  });

  it("DEC-523: Save receipt makes a PDF of just the receipts and hands it to the share sheet or download; no print", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    st.donations = [
      { item_id: "i1", item_title: "Oak dresser", partner_name: "St. Vincent de Paul", partner_address: "100 Main St, Mandeville", chosen_at: "", donated_at: "2026-11-17T18:00:00Z", receipt: true },
      { item_id: "i2", item_title: "Lamp", partner_name: "Habitat ReStore", partner_address: "9 Oak Ave", chosen_at: "", donated_at: null, receipt: false },
    ];
    const lines = donationReceiptLines(st.donations as never);
    expect(lines).toEqual([{ item: "Oak dresser", line: "Your Helpr took it to St. Vincent de Paul, 100 Main St, Mandeville, on Nov 17, 2026." }]);
    mount(<DonationReceipts />);
    fireEvent.click(await screen.findByRole("button", { name: "Save receipt" }));
    await waitFor(() => expect(st.shared.length).toBe(1));
    expect(st.shared[0].fileName).toMatch(/^donation-receipts-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(st.shared[0].blob.type).toBe("application/pdf");
    expect(st.shared[0].blob.size).toBeGreaterThan(500);
    expect(print).not.toHaveBeenCalled();
    print.mockRestore();
  });

  it("DEC-522: each waiting listing shows its photo, description, facts and price rule, and opens as a buyer sees it", async () => {
    // Server: the newest declutter_listed_for_me returns what the card needs.
    expect(newestFunction("declutter_listed_for_me").file).toContain("20261203154627_listed_for_me_shows_the_listing.sql");
    const sql = blankSqlComments(readFileSync(resolve(__dirname, "../../../supabase/migrations/20261203154627_listed_for_me_shows_the_listing.sql"), "utf8"));
    const head = sql.slice(sql.indexOf("CREATE FUNCTION public.declutter_listed_for_me()"), sql.indexOf("LANGUAGE plpgsql")).replace(/\s+/g, " ");
    for (const col of ["description text", "category text", "condition_stars integer", "area_label text", "cover_path text", "photo_count integer", "drops_on boolean"]) {
      expect(head, col).toContain(col);
    }
    st.windows = [{ weekday: 1, starts_local: "17:00:00", ends_local: "20:00:00" }];
    st.listed = [{ item_id: "i1", job_id: "j1", title: "Oak dresser", price_cents: 4000, floor_price_cents: 2500, helpr_first_name: "Dana", sent_at: null,
      description: "Solid oak, six drawers.", category: "furniture", condition_stars: 4, delivery_size: "large", area_label: "Mandeville",
      cover_path: "h/declutter/i1/1.jpg", photo_count: 3, drops_on: true }];
    mount(<ListedForYouCard userId="s1" />);
    const row = (await screen.findByText("Oak dresser")).closest("[data-listed-row]") as HTMLElement;
    expect(row.querySelector("[data-listed-thumb]")).not.toBeNull();
    expect(within(row).getByText("Solid oak, six drawers.")).toBeTruthy();
    expect(within(row).getByText("$40 · drops each evening, never below $25")).toBeTruthy();
    expect(row.querySelector("[data-listed-facts]")?.textContent).toMatch(/Mandeville · 3 photos$/);
    expect(row.querySelector("[data-listed-open]")?.getAttribute("href")).toBe("/declutter/item/i1?preview=buyer");
  });

  it("DEC-519: a seller with no pickup times sees them on the card, and Approve saves them before publishing", async () => {
    st.windows = [];
    st.listed = [{ item_id: "i1", job_id: "j1", title: "Oak dresser", price_cents: 4000, floor_price_cents: 4000, helpr_first_name: "Dana", sent_at: null, photo_count: 1 },
      { item_id: "i2", job_id: "j1", title: "Lamp", price_cents: 1500, floor_price_cents: 1500, helpr_first_name: "Dana", sent_at: null, photo_count: 0 }];
    st.approveOut = [{ item_id: "i1", status: "live" }, { item_id: "i2", error: "photos_required" }];
    mount(<ListedForYouCard userId="s1" />);
    const times = await screen.findByText("Buyers can come:");
    expect(times.closest("[data-approve-pickup-times]")).not.toBeNull();
    expect(document.querySelector("[data-approve-times-line]")?.textContent).toMatch(/5/);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Approve all 2" }));
    await waitFor(() => expect(st.calls).toEqual(["setPickupWindows", "approve"]));
    expect((st.savedWindows as unknown[]).length).toBe(7);
    // Every stuck reason on its own row, not only the first as a toast.
    const lamp = (await screen.findByText("Lamp")).closest("[data-listed-row]") as HTMLElement;
    await waitFor(() => expect(lamp.querySelector("[data-listed-why]")).not.toBeNull());
  });

  it("FTU-1179: Let a friend sell offers only what a friend can do in the app, and promises no listing or pickups", async () => {
    mount(<ManagerPanel />);
    expect(screen.getByText("Someone you trust answers offers and questions for you, and keeps a share of each sale.")).toBeTruthy();
    expect(screen.queryByText(/lists and answers/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ask someone" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search by name" }), { target: { value: "Da" } });
    fireEvent.click((await screen.findAllByRole("button", { name: "Dana R." }))[0]);
    const parts = document.querySelector("[data-manager-parts='setup']") as HTMLElement;
    expect(within(parts).getAllByRole("checkbox").length).toBe(3);
    expect(parts.textContent).not.toMatch(/Prices|Pickups|create, edit, post/);
    expect(parts.textContent).toMatch(/Your drafts \(sent to you to approve\)/);
  });
  it("DEC-518: undo, refund and sweep put a 1-12 photo listing back on sale (publish's rule), and nothing else changed", () => {
    // Each restated body is the one before it with only the photo rule (and the two notices' words) changed.
    const MIG = resolve(__dirname, "../../../supabase/migrations");
    const NEW = "20261203155736_haul_away_puts_back_with_one_photo.sql";
    const before: Record<string, string> = {
      declutter_cancel_haul_away: "20261103173728_q2390_haul_price_withdraw_guarantee_raise_refund_admin_delivery_cart_shops_rent_not_found_is_404.sql",
      declutter_haul_away_job_refunded: "20261017070827_declutter_haul_away.sql",
      declutter_haul_away_sweep: "20261120152652_declutter_haul_away_opt_in.sql",
    };
    const bodyIn = (file: string, fn: string) => {
      const sql = blankSqlComments(readFileSync(resolve(MIG, file), "utf8"));
      const at = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
      expect(at, `${fn} in ${file}`).toBeGreaterThan(-1);
      const open = sql.indexOf("$fn$", at);
      return sql.slice(open, sql.indexOf("$fn$", open + 4)).replace(/\s+/g, " ");
    };
    for (const [fn, old] of Object.entries(before)) {
      expect(newestFunction(fn).file, fn).toContain(NEW);
      const now = bodyIn(NEW, fn);
      expect(now, fn).not.toContain("BETWEEN 3 AND 12");
      expect(now.match(/BETWEEN 1 AND 12/g)?.length, fn).toBe(1);
      const expected = bodyIn(old, fn)
        .replace("BETWEEN 3 AND 12", "BETWEEN 1 AND 12")
        .replace(` stays off sale until it has 3 to 12 photos: add them in My listings to put it back on sale.', i.title)`, ` stays off sale until it has a photo.', i.title)`)
        .replace(` It stays off sale until it has 3 to 12 photos: add them in My listings to put it back on sale.', v_title)`, ` It stays off sale until it has a photo.', v_title)`);
      expect(now, fn).toBe(expected);
    }
  });

  it("DEC-274: a payout's 12th failure is held for review, so staff can release it or record it settled by hand", () => {
    for (const fn of ["declutter_payout_executed", "declutter_manager_payout_executed"]) {
      expect(newestFunction(fn).file, fn).toContain("20261203155413_declutter_payout_gave_up_is_held.sql");
      const body = flat(fn);
      expect(body, fn).toContain("SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END,");
      expect(body, fn).toContain("review_reason = CASE WHEN NOT p_succeeded AND attempts + 1 >= 12 THEN left('gave_up: ' || COALESCE(p_error, 'no reason recorded'), 500)");
    }
    // Rows already stuck the old way are held once.
    const sql = blankSqlComments(readFileSync(resolve(__dirname, "../../../supabase/migrations/20261203155413_declutter_payout_gave_up_is_held.sql"), "utf8"));
    expect(sql.match(/SET status = 'held_for_review'[\s\S]*?WHERE status = 'failed' AND attempts >= 12;/g)?.length).toBe(2);
    // The admin words: a charge refunded or disputed is never paid by hand; any other gave_up says send it by hand.
    expect(heldReasonWords("gave_up: charge is not whole (refunded)")).toMatch(/Do NOT pay it by hand; decide the order first/);
    expect(heldReasonWords("gave_up: card expired")).toBe("Stopped after 12 failed tries. Send it by hand in Stripe, then mark it settled. Detail: card expired");
    // The seller's card offers "Check your payouts" only while tries remain.
    const view = blankComments(readFileSync(resolve(__dirname, "../../components/declutter/DeclutterHandoverViews.tsx"), "utf8"));
    expect(view).toContain('{payout.status === "failed" && (payout.attempts ?? 0) < PAYOUT_TRIES && <FailedPayoutLink />}');
  });
});
