/**
 * Fix queue 12-03, packet Q1-03 (Declutter: Helpr add-ons, manager mode and moving sale). One test per finding,
 * each named by its id.
 *
 * Behaviour in real Postgres:
 *   src/test/pglite/payoutSetupCountsManagerShare.pglite.mjs  (DEC-273: 9 PASS applied 3x; 2 FAIL on the body before)
 *   src/test/pglite/listedForMeShowsTheListing.pglite.mjs     (DEC-522: 8 PASS applied 3x; 6 FAIL on the body before)
 *   src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs    (DEC-274: 12 PASS applied 3x; 7 FAIL on the bodies before)
 *   src/test/pglite/haulAwayPutsBackWithOnePhoto.pglite.mjs   (DEC-518: 7 PASS applied 3x; 4 FAIL on the bodies before)
 *   Review follow-ups (measured 2026-12-03):
 *   src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs    part 2 (DEC-274: manager share after settle by hand; 19 PASS; 9 FAIL with NEW_MIGRATION=skip)
 *   src/test/pglite/listedForMeShowsTheListing.pglite.mjs     (DEC-522 drops_on follows the sweep: 10 PASS; 1 FAIL on the old rule)
 *   src/test/pglite/editListedForMeBeforeApproving.pglite.mjs (DEC-522 edit before approving: 11 PASS; 3 FAIL with NEW_MIGRATION=helpr_old)
 *   src/test/pglite/endedListingPutBackOnSale.pglite.mjs      (DEC-518 put back an ended listing: 12 PASS; 3 FAIL with NEW_MIGRATION=skip)
 *   Second review (measured 2026-12-03):
 *   src/test/pglite/helprJobListingsHideTakenOver.pglite.mjs  (DEC-522 the Helpr can't read a taken-over draft: 10 PASS; 4 FAIL with NEW_MIGRATION=skip)
 *   src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs    part 3 (DEC-274 only a gave-up hold unblocks the manager: 21 PASS; part 3's 'banned' case FAILs with NEW_MIGRATION=gate_any)
 *   src/test/pglite/managedOverviewShowsSentBackNotes.pglite.mjs (DEC-516 point b, submissions in the overview: 10 PASS; 4 FAIL with NEW_MIGRATION=skip)
 *
 * @mutate supabase/migrations/20261211230000_q5_31_free_ask_times_and_haul_away_words.sql |         IF v_photos BETWEEN 1 AND 12 THEN |         IF v_photos BETWEEN 3 AND 12 THEN
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | disabled={pick.isPending} onClick={() => setPicking(r)}> | disabled={pick.isPending} onClick={() => pick.mutate(r)}>
 * @mutate src/components/declutter/ManagerPanel.tsx | if (picked && anyPart && valueOk) setConfirming(true); | if (picked && anyPart && valueOk) send.mutate();
 * @mutate src/components/declutter/ManagerPanel.tsx |   if (block === "needs_hire") return null;\n |
 * @mutate src/components/declutter/DeclutterDonate.tsx | onClick={() => void save()} data-donation-save=""> | onClick={() => window.print()} data-donation-save="">
 * @mutate src/components/declutter/ListedForYouCard.tsx |       await times.saveIfNeeded();\n |
 * @mutate src/components/declutter/ListedForYouCard.tsx | <Link to={`/declutter/item/${r.item_id}?preview=buyer`} | <Link to={`/declutter/item/${r.item_id}`}
 * @mutate supabase/migrations/20261211220000_q5_23_payout_sent_rings_the_bell.sql | UPDATE public.declutter_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END, | UPDATE public.declutter_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' ELSE 'failed' END,
 * @mutate supabase/migrations/20261211220000_q5_23_payout_sent_rings_the_bell.sql | UPDATE public.declutter_manager_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END, | UPDATE public.declutter_manager_payouts\n     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.\n     SET status = CASE WHEN p_succeeded THEN 'succeeded' ELSE 'failed' END,
 * @mutate src/components/admin/adminPayoutBatches/heldReason.ts |   if (m[1] === "gave_up" && /charge is not whole/.test(detail)) { |   if (false) {
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {payout.status === "failed" && (payout.attempts ?? 0) < PAYOUT_TRIES && <FailedPayoutLink />} | {payout.status === "failed" && <FailedPayoutLink />}
 * @mutate src/lib/declutter/donationReceiptsDocument.ts |       doc.addPage();\n      y = MARGIN + 16;\n    }\n    doc.setFont | break;\n    }\n    doc.setFont
 * @mutate src/components/declutter/ManagerPanel.tsx |   const boxes = ALL_PARTS.filter((p) => OFFERED_PARTS.includes(p) \|\| g[`can_${p}` as const]); |   const boxes = OFFERED_PARTS;
 * @mutate src/components/declutter/ManagerPanel.tsx | const heldParts = (g: ManagerGrant) => ALL_PARTS.filter( | const heldParts = (g: ManagerGrant) => OFFERED_PARTS.filter(
 * @mutate src/components/declutter/ManagerPanel.tsx |   const on = heldParts(g).map((p) => managerPartLabel(p, g.seller_first_name)); |   const on = heldParts(g).map(partLabel);
 * @mutate src/components/declutter/ListedForYouCard.tsx |       navigate(`/declutter/sell?item=${id}`); |       navigate(`/declutter?tab=selling`);
 * @mutate supabase/migrations/20261203171626_edit_listed_for_me_before_approving.sql |   IF v_item.status IS DISTINCT FROM 'draft' OR v_decided IS NOT NULL THEN |   IF v_item.status IS DISTINCT FROM 'draft' THEN
 * @mutate supabase/migrations/20261203154627_listed_for_me_shows_the_listing.sql |            (i.sale_mode = 'offers' AND i.drop_pct > 0 |            (true
 * @mutate supabase/migrations/20261203171627_ended_listing_put_back_on_sale.sql |     IF v_photos = 0 THEN | IF false THEN
 * @mutate src/components/declutter/DeclutterReopenListing.tsx |       if (status === "draft") { |       if (false) {
 * @mutate src/components/declutter/ManagerPanel.tsx | const OFFERED_PARTS: ManagerPart[] = ["list", "offers", "messages"]; | const OFFERED_PARTS: ManagerPart[] = ["list", "prices", "offers", "messages", "pickups"];
 * @mutate src/lib/i18n/enDeclSell.ts |   "dsl.mgr.partSendDrafts": "Send your drafts to you for an OK", |   "dsl.mgr.partSendDrafts": "Listings (they can also edit, pause or take down live ones)",
 * @mutate src/lib/i18n/enDeclSell.ts |   "dsl.mgr.partSendDraftsForManager": "Send {seller}'s drafts for their OK", |   "dsl.mgr.partSendDraftsForManager": "Listings (you can also edit, pause or take down live ones)",
 * @mutate supabase/migrations/20261203175350_helpr_job_listings_hide_taken_over.sql |                 WHEN x.taken THEN 'taken_over' |                 WHEN false THEN 'taken_over'
 * @mutate src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx |           {rows.map((r) => isTakenOver(r) ? ( |           {rows.map((r) => false ? (
 * @mutate supabase/migrations/20261203175351_manager_share_waits_unless_gave_up.sql |  AND sp.review_reason LIKE 'gave_up:%')) | ))
 * @mutate supabase/migrations/20261203175352_managed_overview_shows_sent_back_notes.sql |        WHERE sub.seller_id = p_seller AND sub.manager_id = v_g.manager_id) |        WHERE sub.seller_id = p_seller)
 * @mutate src/components/declutter/ManagerActForSeller.tsx |       {sub?.status !== "waiting" && ( |       {true && (
 * @mutate src/components/declutter/ManagerWaitingForOk.tsx | {rows.length === 1 ? t("dsl.mgr.sentOne", { manager }) : t("dsl.mgr.sentMany", { manager, n: rows.length })} | {manager} wrote this listing for you.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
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
  savedParts: [] as unknown[],
  relistOut: "live" as string,
  relisted: [] as string[],
  overview: null as unknown,
  helprRows: [] as unknown[],
  fakeUser: null as null | { id: string },
  waiting: [] as unknown[],
}));

// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k !== "shops" }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchFreeRequestsForItem: vi.fn(async () => st.freeRows),
  pickFreeRequest: vi.fn(async (id: string) => { st.picked.push(id); return { ok: true }; }),
  fetchMyPickupWindows: vi.fn(async () => st.windows),
  setPickupWindows: vi.fn(async (ws: unknown[]) => { st.calls.push("setPickupWindows"); st.savedWindows = ws; }),
  requestAiCheckWithRetry: vi.fn(async () => {}),
  relistListing: vi.fn(async (id: string) => { st.relisted.push(id); return st.relistOut; }),
}));
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/listForSeller")>()),
  fetchListedForMe: vi.fn(async () => st.listed),
  approveListedForMe: vi.fn(async () => { st.calls.push("approve"); return st.approveOut; }),
  declineListedForMe: vi.fn(async () => {}),
  editListedForMe: vi.fn(async (id: string) => { st.calls.push(`edit:${id}`); }),
  fetchHelprJobListings: vi.fn(async () => st.helprRows),
}));
vi.mock("@/hooks/useCurrentUser", async (orig) => {
  const real = await orig<typeof import("@/hooks/useCurrentUser")>();
  // Only the Helpr panel test sets fakeUser; every other test keeps the real hook.
  return { ...real, useCurrentUser: ((...a: Parameters<typeof real.useCurrentUser>) => (st.fakeUser ? { user: st.fakeUser } : real.useCurrentUser(...a))) as typeof real.useCurrentUser };
});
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
  setManagerParts: async (...a: unknown[]) => { st.savedParts.push(a); },
  fetchManagedOverview: async () => st.overview ?? ({ grant_id: "g1", seller_first_name: "Kaci", parts: {}, items: [], offers: [], questions: [], orders: [] }),
  fetchWaitingDrafts: async () => st.waiting,
}));

import { FreeRequestsForGiver } from "@/components/declutter/DeclutterFreeClaim";
import ManagerPanel from "@/components/declutter/ManagerPanel";
import ManagerWaitingForOk from "@/components/declutter/ManagerWaitingForOk";
import { DonationReceipts } from "@/components/declutter/DeclutterDonate";
import { ListedForYouCard } from "@/components/declutter/ListedForYouCard";
import { buildDonationReceiptsPdf, donationReceiptLines } from "@/lib/declutter/donationReceiptsDocument";
import { heldReasonWords } from "@/components/admin/adminPayoutBatches/heldReason";
import { PutBackOnSaleButton } from "@/components/declutter/DeclutterReopenListing";
import ListForSellerPanelOpen from "@/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen";
import { toast } from "sonner";

function mount(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{ui}</QueryClientProvider></MemoryRouter>);
}

const flat = (fn: string) => blankSqlComments(newestFunction(fn).body ?? "").replace(/\s+/g, " ");

beforeEach(() => {
  st.calls = []; st.picked = []; st.freeRows = []; st.windows = []; st.savedWindows = []; st.listed = []; st.approveOut = [];
  st.donations = []; st.shared = []; st.block = null; st.prompt = "none"; st.grants = []; st.offered = []; st.savedParts = []; st.relistOut = "live"; st.relisted = [];
  st.overview = null; st.helprRows = []; st.fakeUser = null; st.waiting = [];
  st.hits = [{ user_id: "d1", full_name: "Dana Rivers", avatar_url: null }, { user_id: "d2", full_name: "Dana Rivers", avatar_url: null }];
});

// FTU-0843: "Ask someone" is now the friend choice inside the one Get help selling sheet.
async function openFriend() {
  fireEvent.click(screen.getByRole("button", { name: "Get help selling" }));
  fireEvent.click(screen.getByTestId("get-help-friend"));
  await screen.findByText("Their share"); // the form is a lazy chunk
}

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
    // The sheet closed and the row's Pick is reachable again (a modal sheet hides it from the role query).
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Pick" })).toBeTruthy();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(st.picked).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Give it to Ann G." }));
    await waitFor(() => expect(st.picked).toEqual(["r1"]));
  });

  it("DEC-524: each member hit shows a photo, and the offer waits for a second look with the photo", async () => {
    mount(<ManagerPanel />);
    await openFriend();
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

  it("DEC-523: a long receipt list goes on to more pages; no receipt is left off", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      item_id: `i${i}`, item_title: `Donated thing ${i + 1}`, partner_name: "St. Vincent de Paul", partner_address: "100 Main St, Mandeville",
      chosen_at: "", donated_at: "2026-11-17T18:00:00Z", receipt: true,
    }));
    const pdf = await buildDonationReceiptsPdf(rows as never, new Date("2026-12-03T12:00:00Z"));
    const text = atob(pdf.base64);
    for (let i = 1; i <= 30; i++) expect(text, `receipt ${i}`).toContain(`(Donated thing ${i})`);
    expect((text.match(/\/Type \/Page\b(?!s)/g) ?? []).length).toBeGreaterThan(1);
    expect(text).toContain("It doesn't state a value");
  });

  it("DEC-522: each waiting listing shows its photo, description, facts and price rule, and opens as a buyer sees it", async () => {
    // Server: the newest declutter_listed_for_me returns what the card needs.
    expect(newestFunction("declutter_listed_for_me").file).toContain("20261203154627_listed_for_me_shows_the_listing.sql");
    const sql = blankSqlComments(readFileSync(resolve(__dirname, "../../../supabase/migrations/20261203154627_listed_for_me_shows_the_listing.sql"), "utf8"));
    const head = sql.slice(sql.indexOf("CREATE FUNCTION public.declutter_listed_for_me()"), sql.indexOf("LANGUAGE plpgsql")).replace(/\s+/g, " ");
    for (const col of ["description text", "category text", "condition_stars integer", "area_label text", "cover_path text", "photo_count integer", "drops_on boolean"]) {
      expect(head, col).toContain(col);
    }
    // DEC-522 review: drops_on follows the price drop sweep's own conditions (offers mode, a step above 0).
    expect(flat("declutter_listed_for_me")).toContain("(i.sale_mode = 'offers' AND i.drop_pct > 0 AND pv.floor_price_cents IS NOT NULL AND pv.floor_price_cents < i.price_cents AND NOT COALESCE(i.drops_stopped, false))");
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

  it("DEC-522 review: Edit before approving makes it her draft (server) and opens her sell form on it (app)", async () => {
    // Server: the seller's own waiting listing, through its link, becomes her draft; the Helpr's paths skip a decided link.
    expect(newestFunction("declutter_edit_listed_for_me").file).toContain("20261203171626_edit_listed_for_me_before_approving.sql");
    const take = flat("declutter_edit_listed_for_me");
    expect(take).toContain("WHERE i.id = p_item_id AND l.item_id = i.id AND i.seller_id = v_uid AND l.seller_id = v_uid AND l.decided_at IS NULL AND i.status = 'pending_seller_approval'");
    expect(take).toContain("UPDATE public.declutter_listed_for_seller SET decided_at = now()");
    expect(flat("declutter_list_for_seller_draft")).toContain("IF v_item.status IS DISTINCT FROM 'draft' OR v_decided IS NOT NULL THEN");
    expect(flat("declutter_helpr_send_listings").match(/l\.decided_at IS NULL/g)?.length).toBe(3);
    // App: the button is on the waiting row, and opens the sell form on that item.
    st.windows = [{ weekday: 1, starts_local: "17:00:00", ends_local: "20:00:00" }];
    st.listed = [{ item_id: "i1", job_id: "j1", title: "Oak dresser", price_cents: 4000, floor_price_cents: 2500, helpr_first_name: "Dana", sent_at: null, photo_count: 1 }];
    const Where = () => <p data-where="">{useLocation().pathname + useLocation().search}</p>;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter initialEntries={["/declutter"]}><QueryClientProvider client={qc}><Routes>
      <Route path="/declutter" element={<ListedForYouCard userId="s1" />} />
      <Route path="/declutter/sell" element={<Where />} />
    </Routes></QueryClientProvider></MemoryRouter>);
    const row = (await screen.findByText("Oak dresser")).closest("[data-listed-row]") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "More choices for Oak dresser" })); // FTUD-353: behind "..."
    fireEvent.click(within(row).getByRole("button", { name: "Edit Oak dresser before approving" }));
    await waitFor(() => expect(st.calls).toEqual(["edit:i1"]));
    expect((await screen.findByText("/declutter/sell?item=i1")).hasAttribute("data-where")).toBe(true);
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
    await openFriend();
    expect(screen.getByText("Someone you trust answers offers and questions for you, and keeps a share of each sale.")).toBeTruthy();
    expect(screen.queryByText(/lists and answers/)).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search by name" }), { target: { value: "Da" } });
    fireEvent.click((await screen.findAllByRole("button", { name: "Dana R." }))[0]);
    const parts = document.querySelector("[data-manager-parts='setup']") as HTMLElement;
    expect(within(parts).getAllByRole("checkbox").length).toBe(3);
    expect(parts.textContent).not.toMatch(/Prices|Pickups|create, edit, post/);
    // FTU-1179 second review: the label says only what the app lets the manager do today (send her drafts for an OK).
    expect(parts.textContent).toContain("Send your drafts to you for an OK");
    expect(parts.textContent).not.toMatch(/\bedit\b|pause|take down|create|post\b/i);
  });

  const grant = (over: Record<string, unknown>) => ({ id: "g1", role: "seller", seller_id: "k1", manager_id: "d1", seller_first_name: "Kaci",
    manager_first_name: "Dana", status: "active", share_type: "percent", share_pct: 20, share_cents: null, can_list: true, can_prices: true,
    can_offers: false, can_messages: true, can_pickups: false, created_at: "", responded_at: null, ended_at: null, ...over });

  it("FTU-1179 review: an older grant's Prices shows on the seller's card and can be unticked; Save sends prices:false", async () => {
    st.grants = [grant({})];
    mount(<ManagerPanel only="status" />);
    const card = document.querySelector("[data-manager-managed-by]") as HTMLElement;
    expect(card.textContent).toMatch(/Prices/);
    expect(card.textContent).toContain("Dana can't put a new listing up. You approve each one first.");
    expect(card.textContent).not.toMatch(/can't post anything/);
    fireEvent.click(screen.getByRole("button", { name: /^Change what .+ handles$/ } /* FTU-1221: dsl.mgr.changeParts names the manager */));
    const picker = document.querySelector("[data-manager-parts='change']") as HTMLElement;
    expect(within(picker).getAllByRole("checkbox").length).toBe(4);
    const prices = within(picker).getByText("Prices").closest("label")!.querySelector("[role='checkbox']") as HTMLElement;
    expect(prices.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(prices);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(st.savedParts.length).toBe(1));
    expect(st.savedParts[0]).toEqual(["g1", { list: true, prices: false, offers: false, messages: true, pickups: false }]);
  });

  it("FTU-1179 review: the manager's offer card lists every part held, in the manager's own words", () => {
    st.grants = [grant({ role: "manager", status: "offered", can_pickups: true })];
    mount(<ManagerPanel only="status" />);
    const card = document.querySelector("[data-manager-offer]") as HTMLElement;
    expect(card.textContent).toContain("Send Kaci's drafts for their OK");
    // No promise without a screen behind it: the manager has no edit, pause, take down or new-listing screen yet.
    expect(card.querySelector("p.text-ds-13")?.textContent).not.toMatch(/\bedit\b|pause|take down|create|write/i);
    expect(card.textContent).toMatch(/Prices/);
    expect(card.textContent).toMatch(/Pickups/);
    expect(card.textContent).not.toMatch(/sent to you to approve|drafts come to you/);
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
      // Q4-49 (DEC-535) restated the refund trigger's function later; that newest body must keep the 1-12 rule too.
      const newestFile = newestFunction(fn).file;
      if (fn === "declutter_haul_away_job_refunded" && /20261209180500_declutter_addons_q4_49|20261211230000_q5_31/.test(newestFile)) {
        // Q5-31 (DEC-566) restated it again, only its notices' words changed (the Selling tab).
        const later = bodyIn(newestFile, fn);
        expect(later, fn).not.toContain("BETWEEN 3 AND 12");
        expect(later.match(/BETWEEN 1 AND 12/g)?.length, fn).toBe(1);
      } else if (fn === "declutter_haul_away_sweep" && newestFile.includes("20261211230000_q5_31")) {
        // Q5-31 (DEC-566) restated the sweep with only its notices' words changed: the Selling tab, not My listings.
        const later = bodyIn("20261211230000_q5_31_free_ask_times_and_haul_away_words.sql", fn);
        expect(later, fn).toBe(bodyIn(NEW, fn).split("from My listings.").join("from the Selling tab.").split("take it down in My listings.").join("take it down in the Selling tab."));
      } else expect(newestFile, fn).toContain(NEW);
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

  it("DEC-518 review: an ended listing no haul-away holds can be put back on sale (server, Selling row, item page)", async () => {
    // Server: relist takes an ended listing with no haul-away row and not ended by the fourth round.
    expect(newestFunction("declutter_relist_listing").file).toContain("20261203171627_ended_listing_put_back_on_sale.sql");
    const body = flat("declutter_relist_listing");
    expect(body).toContain("IF v_item.status = 'ended' THEN IF EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.item_id = p_item_id) OR (v_item.relist_count >= 3 AND v_item.listed_until IS NOT NULL AND v_item.listed_until <= now()) THEN");
    expect(body).toContain("IF v_photos = 0 THEN UPDATE public.declutter_items SET status = 'draft'");
    expect(newestFunction("declutter_my_ended_put_back").file).toContain("20261203171627_ended_listing_put_back_on_sale.sql");
    // Both screens draw the button for an ended row the server lists.
    const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "../../components/declutter", f), "utf8"));
    expect([src("DeclutterHomeView.tsx"), src("DeclutterMyListingsView.tsx")].join("\n")).toContain(`{item.status === "ended" && !haulById.get(item.id) && endedPutBack.data?.has(item.id) && (`);
    expect([src("DeclutterHomeView.tsx"), src("DeclutterMyListingsView.tsx")].join("\n")).toContain("<PutBackOnSaleButton itemId={item.id} quiet />");
    expect([src("DeclutterItemView.tsx"), src("declutterItemLazy.tsx"), src("useItemSellerReads.ts")].join("\n")).toContain(`{it.status === "ended" && endedPutBack.data?.has(it.id) && <div className="mt-3"><PutBackOnSaleButton itemId={it.id} /></div>}`);
    // App: with a photo it goes live; with none it opens the sell form on her draft.
    const Where = () => <p data-where="">{useLocation().pathname + useLocation().search}</p>;
    const put = (entry: string) => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(<MemoryRouter initialEntries={[entry]}><QueryClientProvider client={qc}><Routes>
        <Route path="/declutter" element={<PutBackOnSaleButton itemId="e1" />} />
        <Route path="/declutter/sell" element={<Where />} />
      </Routes></QueryClientProvider></MemoryRouter>);
    };
    const first = put("/declutter");
    fireEvent.click(screen.getByRole("button", { name: "Put back on sale" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("It's back on sale."));
    expect(st.relisted).toEqual(["e1"]);
    first.unmount();
    st.relistOut = "draft";
    put("/declutter");
    fireEvent.click(screen.getByRole("button", { name: "Put back on sale" }));
    expect(await screen.findByText("/declutter/sell?item=e1")).toBeTruthy();
    expect(toast).toHaveBeenCalledWith("Add a photo, then post it.");
  });

  it("DEC-274: a payout's 12th failure is held for review, so staff can release it or record it settled by hand", () => {
    for (const fn of ["declutter_payout_executed", "declutter_manager_payout_executed"]) {
      // Restated since by Q5-23 (20261211220000, "payout sent" rings the bell); the 12-tries hold is unchanged.
      expect(newestFunction(fn).file, fn).toContain("20261211220000_q5_23_payout_sent_rings_the_bell.sql");
      const body = flat(fn);
      expect(body, fn).toContain("SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END,");
      expect(body, fn).toContain("review_reason = CASE WHEN NOT p_succeeded AND attempts + 1 >= 12 THEN left('gave_up: ' || COALESCE(p_error, 'no reason recorded'), 500)");
    }
    // Rows already stuck the old way are held once.
    // (one-time UPDATEs, never restated: read the migration that holds them)
    const MIG = resolve(__dirname, "../../../supabase/migrations");
    const holdOnce = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()
      .find((f) => /WHERE status = 'failed' AND attempts >= 12;/.test(readFileSync(resolve(MIG, f), "utf8")));
    const sql = blankSqlComments(readFileSync(resolve(MIG, holdOnce ?? "missing.sql"), "utf8"));
    expect(sql.match(/SET status = 'held_for_review'[\s\S]*?WHERE status = 'failed' AND attempts >= 12;/g)?.length).toBe(2);
    // The admin words: a charge refunded or disputed is never paid by hand; any other gave_up says send it by hand.
    expect(heldReasonWords("gave_up: charge is not whole (refunded)")).toMatch(/Do NOT pay it by hand; decide the order first/);
    expect(heldReasonWords("gave_up: card expired")).toBe("Stopped after 12 failed tries. Send it by hand in Stripe, then mark it settled. Detail: card expired");
    // The seller's card offers "Check your payouts" only while tries remain.
    const view = blankComments(readFileSync(resolve(__dirname, "../../components/declutter/DeclutterHandoverViews.tsx"), "utf8"));
    expect(view).toContain('{payout.status === "failed" && (payout.attempts ?? 0) < PAYOUT_TRIES && <FailedPayoutLink />}');
  });

  it("DEC-522 second review: the Helpr can't read a listing the seller took over, and is told she has it (not 'Approved')", async () => {
    // Server: the newest declutter_helpr_job_listings sends nothing of a taken-over draft and reads 'taken_over'.
    expect(newestFunction("declutter_helpr_job_listings").file).toContain("20261203175350_helpr_job_listings_hide_taken_over.sql");
    const body = flat("declutter_helpr_job_listings");
    expect(body).toContain("CROSS JOIN LATERAL (SELECT (i.status = 'draft' AND l.decided_at IS NOT NULL) AS taken) x");
    expect(body).toContain("WHEN x.taken THEN 'taken_over'");
    for (const col of ["i.title", "i.description", "i.category", "i.condition_stars", "i.delivery_size", "i.price_cents", "i.area_label"]) {
      expect(body, col).toContain(`CASE WHEN x.taken THEN NULL ELSE ${col} END`);
    }
    // App: the Helpr's panel words it truthfully and shows no title or price for it.
    st.fakeUser = { id: "helpr-1" };
    st.helprRows = [
      { item_id: "i1", title: null, status: "taken_over", sent_at: "2026-12-03T10:00:00Z" },
      { item_id: "i2", title: "Brass lamp", description: "", category: "home", condition_stars: 3, delivery_size: "small", price_cents: 1500,
        floor_price_cents: 1000, area_label: "Covington", status: "pending_seller_approval", photo_count: 1, sent_at: "2026-12-03T10:00:00Z" },
    ];
    mount(<ListForSellerPanelOpen jobId="j1" job={{ category: "declutter_help" }} posterName="Ann Guidry" />);
    const taken = (await screen.findByText("Ann took this one over to edit it.")).closest("[data-list-for-seller-taken-over]") as HTMLElement;
    expect(taken.textContent).toBe("A listing you wroteAnn took this one over to edit it.");
    expect(taken.textContent).not.toMatch(/Approved|\$/);
    expect(screen.getByText("Brass lamp")).toBeTruthy();
    // A taken-over row is never counted as one of his drafts to send.
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
  });

  it("DEC-274 second review: only a seller payout that gave up, once settled, lets the manager's share go out by itself", () => {
    expect(newestFunction("declutter_manager_payouts_due").file).toContain("20261203175351_manager_share_waits_unless_gave_up.sql");
    expect(flat("declutter_manager_payouts_due")).toContain(
      "AND (sp.review_held_at IS NULL OR (sp.status IN ('succeeded', 'settled_by_hand') AND sp.review_reason LIKE 'gave_up:%'))");
  });

  it("DEC-516 point b (partial): the manager sees a draft waiting for her OK, and her note when she sends one back", async () => {
    // Server: the overview returns this manager's submissions to this seller, only while 'list' is on.
    expect(newestFunction("declutter_managed_overview").file).toContain("20261203175352_managed_overview_shows_sent_back_notes.sql");
    const body = flat("declutter_managed_overview");
    expect(body).toContain("'submissions', CASE WHEN v_g.can_list THEN");
    expect(body).toContain("WHERE sub.seller_id = p_seller AND sub.manager_id = v_g.manager_id)");
    // App: the manager's "Kaci's" view.
    st.grants = [{ id: "g1", role: "manager", seller_id: "k1", manager_id: "d1", seller_first_name: "Kaci", manager_first_name: "Dana",
      status: "active", share_type: "percent", share_pct: 20, share_cents: null, can_list: true, can_prices: false, can_offers: false,
      can_messages: false, can_pickups: false, created_at: "", responded_at: null, ended_at: null }];
    st.overview = { grant_id: "g1", seller_first_name: "Kaci", parts: { list: true, prices: false, offers: false, messages: false, pickups: false },
      items: [
        { id: "a", title: "Oak dresser", status: "draft", price_cents: 4000, updated_at: "", photo_path: null },
        { id: "b", title: "Lamp", status: "draft", price_cents: 1500, updated_at: "", photo_path: null },
        { id: "c", title: "Rug", status: "draft", price_cents: 2000, updated_at: "", photo_path: null },
      ],
      offers: [], questions: [], orders: [],
      submissions: [
        { item_id: "a", status: "sent_back", note: "Price is too high, try 30", decided_at: "2026-12-03T10:00:00Z" },
        { item_id: "b", status: "waiting", note: null, decided_at: null },
      ] };
    mount(<ManagerPanel only="status" />);
    fireEvent.click(screen.getByRole("tab", { name: "Kaci's" }));
    const sentBack = (await screen.findByText("Kaci sent it back: \"Price is too high, try 30\"")).closest("[data-act-draft]") as HTMLElement;
    expect(within(sentBack).getByRole("button", { name: "Send to Kaci for OK" })).toBeTruthy();
    const waiting = document.querySelector("[data-act-draft='b']") as HTMLElement;
    expect(within(waiting).getByText("Waiting for Kaci to OK it")).toBeTruthy();
    expect(within(waiting).queryByRole("button")).toBeNull();
    const fresh = document.querySelector("[data-act-draft='c']") as HTMLElement;
    expect(within(fresh).getByRole("button", { name: "Send to Kaci for OK" })).toBeTruthy();
    expect(fresh.querySelector("[data-act-draft-waiting],[data-act-draft-sent-back]")).toBeNull();
  });

  it("DEC-516 (fold): the seller's Waiting for your OK says the manager sent it, never that the manager wrote it", async () => {
    st.grants = [{ id: "g1", role: "seller", seller_id: "k1", manager_id: "d1", seller_first_name: "Kaci", manager_first_name: "Dana",
      status: "active", share_type: "percent", share_pct: 20, share_cents: null, can_list: true, can_prices: false, can_offers: false,
      can_messages: false, can_pickups: false, created_at: "", responded_at: null, ended_at: null }];
    st.windows = [{ weekday: 1, starts_local: "17:00:00", ends_local: "20:00:00" }];
    st.waiting = [{ item_id: "a", title: "Oak dresser", price_cents: 4000, submitted_at: "" }];
    mount(<ManagerWaitingForOk userId="k1" />);
    const line = (await screen.findByText(/Dana sent this listing for your OK\./)) as HTMLElement;
    expect(line.textContent).not.toMatch(/wrote/);
  });

  it("DEC-519 nit: the half-hour steps comment sits on TIME_STEPS again", () => {
    const src = readFileSync(resolve(__dirname, "../../components/declutter/DeclutterPickupTimes.tsx"), "utf8");
    expect(src).toContain('/** Half-hour steps from 6:00 AM to 10:00 PM, as "HH:MM". */\nexport const TIME_STEPS: string[] =');
  });
});
