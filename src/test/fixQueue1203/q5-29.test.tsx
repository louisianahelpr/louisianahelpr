/**
 * Fix queue 12-03, packet Q5-29 (Declutter: Helpr add-ons, manager mode, moving sale).
 * DEC-373  bulk bar clears the floating dock
 * DEC-376  Edit listing has Back, and asks before dropping unsaved edits
 * DEC-556  a hauled-away item is Selling history; an off-sale item can opt into haul-away
 * DEC-561  Approve says "on sale now" only when it is
 * DEC-102 / DEC-550  SQL (proof: src/test/pglite/q529ManagerWithdrawnAndBundleOut.pglite.mjs)
 */
// @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantCompare.tsx | sticky bottom-2 z-10 | sticky bottom-safe-nav z-10
// @mutate src/components/declutter/BulkActions.tsx | className="sticky bottom-2 z-10 | className="sticky bottom-safe-nav z-10
// @mutate src/components/declutter/hauledAway.ts | i.status === "ended" && hauled.has(i.id) | i.status === "ended" && false
// @mutate src/components/declutter/ManagerWaitingForOk.tsx | ?.result === "pending_review" ? "lfs.ap.approvedCheck" | ?.result === "never" ? "lfs.ap.approvedCheck"
// @mutate supabase/migrations/20261215194349_dec081_one_strike_per_missed_checkout.sql | OR public.declutter_member_out(v_req.buyer_id) | OR false
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync, trackedFiles } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => true }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchItemHandovers: async () => ["porch"],
  fetchMyPickupWindows: async () => [],
  fetchPhotos: async () => [{ id: "p1", item_id: "i1", storage_path: "u1/declutter/i1/a.jpg", position: 0 }],
  fetchHaulAwayOptIn: async () => false,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/components/declutter/SellPorchDays", () => ({ SellPorchDays: () => null }));

import { DeclutterEditListing } from "@/components/declutter/DeclutterEditListing";
import { isListingsRow } from "@/components/declutter/myItemsQuery";
import { isHauledAway } from "@/components/declutter/hauledAway";
import { TakenDownSection } from "@/components/declutter/DeclutterTakenDown";
import { HaulAwayItemLine } from "@/components/declutter/DeclutterHaulAway";
import { enListForSeller } from "@/lib/i18n/enListForSeller";
import { esListForSeller } from "@/lib/i18n/esListForSeller";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";

const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../../", p), "utf8"));
const ITEM = {
  id: "i1", seller_id: "u1", status: "live", title: "Oak rocking chair", description: "Solid.", category: "furniture",
  condition_stars: 4, delivery_size: "large", price_cents: 4000, current_price_cents: 4000, area_label: "Mid-City",
  area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-20", live_at: "2026-10-20", porch_ok: true, handovers: ["porch"],
} as const;
const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>;

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});

describe("Q5-29", () => {
  // DEC-373 asked for the bar to clear the dock. DSE-10 measured it (12-28): inside AppPage's scroller, whose padding already
  // clears the dock, bottom-safe-nav put it 224 px up, over the rows. bottom-2 sits 8 px above that padding, clear of the dock.
  it("DEC-373 / DSE-10: the bulk bar sits just above the scroller's own dock clearance", () => {
    const s = src("src/components/declutter/BulkActions.tsx");
    expect(s).toContain('className="sticky bottom-2 z-10 ');
    expect(s).not.toContain("sticky bottom-safe-nav");
    // The clearance it relies on: the scroller carries it.
    expect(src("src/components/AppPage.tsx")).toContain("pb-safe-nav");
  });

  it("DSE-10: a sticky bar counts the dock itself only where nothing around it already does", () => {
    // Both were read on 2026-12-29. FormStep fills the gap under its bar with a band, on a screen with no dock. The invite
    // bar's page scrolls the document, whose padding is on a plain wrapper, so the dock is counted once there.
    const own = trackedFiles().filter((f) => f.startsWith("src/") && f.endsWith(".tsx") && !f.includes(".test.") && !f.startsWith("src/test/"))
      .filter((f) => /(?<![\w-])sticky(?![\w-])[^"`\n]*\bbottom-safe-nav\b/.test(src(f)));
    expect(own.sort()).toEqual(["src/pages/post-job/FormStep.tsx", "src/pages/user/InviteToJobBar.tsx"]);
    expect(src("src/pages/post-job/FormStep.tsx")).toContain('data-testid="post-job-bar-band"');
    expect(src("src/pages/user/UserProfile.tsx")).toContain('<div className="min-h-screen bg-premium-page pb-safe-nav">');
    expect(src("src/pages/posts/postedJobs/applicantsPanel/ApplicantCompare.tsx")).toContain("sticky bottom-2 z-10");
  });

  it("DEC-376: Edit listing has a Back beside Save, and reports unsaved edits", async () => {
    const onBack = vi.fn();
    const onDirty = vi.fn();
    render(wrap(<DeclutterEditListing item={ITEM as never} onDone={() => {}} onBack={onBack} onDirty={onDirty} />));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
    await waitFor(() => expect(onDirty).toHaveBeenCalledWith(false));
    expect(onDirty).not.toHaveBeenCalledWith(true);
    fireEvent.change(document.getElementById("edit-title") as HTMLInputElement, { target: { value: "Oak rocking chair, sanded" } });
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(true));
    fireEvent.change(document.getElementById("edit-title") as HTMLInputElement, { target: { value: "Oak rocking chair" } });
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(false));
  });

  it("DEC-376: the Manage sheet asks 'Leave without saving?' before the X, a swipe or Back drops dirty edits", () => {
    const s = src("src/components/declutter/DeclutterManageListing.tsx");
    expect(s).toContain('if (!o && view === "edit" && editDirty) { setLeaveTo("close"); return; }');
    expect(s).toContain('onBack={() => (editDirty ? setLeaveTo("menu") : setView("menu"))}');
    expect(s).toContain('title={t("dset.leaveQ")}');
    expect(s).toContain('cancelLabel={t("dset.keepEditing")}');
    expect(enListingParts["lp.ed.leaveBody"]).toBe("Your changes to this listing aren't saved yet.");
    expect(esListingParts["lp.ed.leaveBody"]).toBeTruthy();
  });

  it("DEC-556: a hauled-away item is history, not a Your listings row; an off-sale one is not hauled", () => {
    const hauled = new Set(["h1"]);
    expect(isHauledAway({ id: "h1", status: "ended" }, hauled)).toBe(true);
    expect(isHauledAway({ id: "h2", status: "ended" }, hauled)).toBe(false);
    expect(isHauledAway({ id: "h1", status: "live" }, hauled)).toBe(false);
    expect(isListingsRow({ status: "ended" })).toBe(true);
    expect(src("src/components/declutter/DeclutterMyListingsView.tsx")).toContain('!(i.status === "ended" && haulById.get(i.id)?.state === "hauled")'); // the Your listings list moved out of DeclutterHomeView
    expect(src("src/components/declutter/DeclutterMineViews.tsx")).toContain("isHauledAway(i, hauledIds)");
    render(wrap(<TakenDownSection items={[{ ...ITEM, id: "h1", status: "ended", title: "Old couch" } as never]} />));
    expect(screen.getByText("A Helpr hauled this away.")).toBeTruthy();
    expect(screen.getByText("Old couch")).toBeTruthy();
  });

  it("DEC-556: an off-sale ('ended') listing with no haul-away row gets the haul-away opt-in line", async () => {
    vi.doMock("@/lib/declutter/api", async (orig) => ({ ...(await orig<object>()), fetchHaulAwayOptIn: async () => false }));
    render(wrap(<HaulAwayItemLine row={undefined} itemId="e1" itemStatus="ended" />));
    expect(await screen.findByText("If it doesn't sell, offer me a haul-away")).toBeTruthy();
    const { container } = render(wrap(<HaulAwayItemLine row={undefined} itemId="l1" itemStatus="live" />));
    expect(container.querySelector("[data-haul-opt-in]")).toBeNull();
  });

  it("DEC-561: a listing held for the photo check is not announced as on sale", () => {
    expect(enListForSeller["lfs.ap.approvedOne"]).toBe("Approved. It's on sale now.");
    expect(enListForSeller["lfs.ap.approvedCheck"]).toBe("Approved. We're giving the photos a quick check. It goes on sale right after.");
    expect(esListForSeller["lfs.ap.approvedCheck"]).toBeTruthy();
    expect(src("src/components/declutter/ListedForYouCard.tsx")).toContain('up[0].status === "pending_review"');
    expect(src("src/components/declutter/ManagerWaitingForOk.tsx")).toContain('?.result === "pending_review" ? "lfs.ap.approvedCheck" : "lfs.ap.approvedOne"');
  });

  it("DEC-102 / DEC-550: the new migration refuses an out buyer, tells the invitee, retires the old notice", () => {
    const dir = resolve(__dirname, "../../../supabase/migrations");
    const sql = blankSqlComments(readFileSync(resolve(dir, "20261211210050_q5_29_manager_withdrawn_notice_and_bundle_member_out.sql"), "utf8"));
    expect(sql).toContain("IF public.member_under_18(v_req.buyer_id) OR public.declutter_member_out(v_req.buyer_id) THEN");
    expect(sql).toContain("IF v_to = 'withdrawn' THEN");
    expect(sql).toContain("PERFORM public.declutter_notice_ref(v_id);");
    expect(sql).toMatch(/CREATE TRIGGER trg_declutter_manager_grants_retire_notices[\s\S]*EXECUTE FUNCTION public\.declutter_retire_ref_notices\(\)/);
    expect(readdirSync(resolve(__dirname, "../pglite"))).toContain("q529ManagerWithdrawnAndBundleOut.pglite.mjs");
  });
});
