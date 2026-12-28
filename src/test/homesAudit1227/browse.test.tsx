/**
 * Listing a home and finding one (homes audit 12-27).
 *   HOM-07 "1,450" sq ft was refused with "check every box"; each box now reads commas and names its own error.
 *   HOM-08 "Show my listing" published the old words while new ones sat unsaved. HOM-06 the end of a listing asks first.
 *   HOM-18 Browse stopped at 30 homes and said that was everything. HOM-30 one photo with a mouse.
 *   HOM-36 a failed read said the home was gone. HOM-37 "Saved homes 3" opened a list of 1.
 * Server half (town and ZIP matching, rent per month, how a listing ends): homesAudit1227.pglite.mjs.
 *
 * @mutate src/lib/rentals/listingDraft.ts |   if (cents === null) return say("hm.le.bad.money"); |   if (cents === null) return null;
 * @mutate src/components/rentals/listings/editorParts.tsx |     if (dirty && !(await saveNow())) return; |     if (false) return;
 * @mutate src/components/rentals/listings/editorParts.tsx |           <Button key={e} type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAsking(e)}> |           <Button key={e} type="button" size="sm" variant="outline" disabled={busy} onClick={() => m.mutate(e)}>
 * @mutate src/components/rentals/listings/RentBrowse.tsx |     getNextPageParam: (last, pages) => (last.length < BROWSE_PAGE ? undefined : pages.length * BROWSE_PAGE), |     getNextPageParam: () => undefined,
 * @mutate src/components/rentals/listings/ListingView.tsx |           go(now + (e.key === "ArrowRight" ? 1 : -1)); |           void 0;
 * @mutate src/components/rentals/listings/ListingView.tsx |     if (!q.isError) return <ListingSkeleton />; |     if (true) return <ListingUnavailable talk />;
 * @mutate src/components/rentals/listings/SavedHomes.tsx |       {gone.length > 0 && |       {false &&
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const lib = vi.hoisted(() => ({
  fetchBrowseListings: vi.fn(), fetchBrowseSaleListings: vi.fn(async () => []), fetchListing: vi.fn(), fetchMyListing: vi.fn(), fetchListingPhotos: vi.fn(async () => []),
  saveListing: vi.fn(async (..._a: unknown[]) => "11111111-1111-4111-8111-111111111111"), saveSaleListing: vi.fn(), setListingStatus: vi.fn(async (..._a: unknown[]) => undefined),
  addListingPhoto: vi.fn(), removeListingPhoto: vi.fn(async (..._a: unknown[]) => undefined), listingPhotoUrl: (p: string) => `https://cdn.test/${p}`, listingRefExpired: () => false,
}));
vi.mock("@/lib/rentals/listings", () => lib);
const saved = vi.hoisted(() => ({ ids: [] as string[], list: [] as unknown[], set: vi.fn(async (..._a: unknown[]) => false) }));
vi.mock("@/lib/rentals/savedHomes", () => ({ fetchSavedHomeIds: async () => new Set(saved.ids), fetchSavedListings: async () => saved.list, setSavedHome: saved.set }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" }, profile: {}, isLoading: false }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/components/sections/ExploreSwitcher", () => ({ useSectionPreview: () => false }));

import ListingEditor from "@/components/rentals/listings/ListingEditor";
import ListingView from "@/components/rentals/listings/ListingView";
import { HomesListings } from "@/components/rentals/listings/RentBrowse";
import { SavedHomes } from "@/components/rentals/listings/SavedHomes";
import { EMPTY_RENT, EMPTY_SALE, LISTING_LIMITS, rentDraftErrors, rentFields, saleDraftErrors, saleFields } from "@/lib/rentals/listingDraft";

const ID = "11111111-1111-4111-8111-111111111111";
const wrap = (at: string, ui?: React.ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/rentals/listings/:id" element={<ListingView />} />
        <Route path="/rentals/listings/:id/edit" element={<ListingEditor />} />
        <Route path="*" element={ui ?? null} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
beforeEach(() => {
  vi.clearAllMocks();
  saved.ids = [];
  saved.list = [];
});

describe("a listing's boxes (HOM-07)", () => {
  const RENT = { ...EMPTY_RENT, headline: "Bright 2 bedroom", rent: "1,200.50", available_on: "2027-01-01" };
  it("reads commas, and a blank optional box is blank", () => {
    expect(rentDraftErrors({ ...RENT, sq_ft: "1,450", deposit: "" })).toEqual({});
    expect(rentFields({ ...RENT, sq_ft: "1,450" })).toMatchObject({ rent_cents: 120050, sq_ft: 1450, deposit_cents: null, lease_months_min: null });
    expect(saleFields({ ...EMPTY_SALE, headline: "Brick home", price: "$245,000", lot_sq_ft: "10,890", year_built: "1995" })).toMatchObject({ sale_price_cents: 24500000, lot_sq_ft: 10890, year_built: 1995 });
  });
  it("what can't be read is that box's error, never a 0", () => {
    const e = rentDraftErrors({ ...RENT, rent: "twelve", deposit: "1.2.3", sq_ft: "big", lease_min: "12", lease_max: "6", available_on: "", headline: "Hi" });
    expect(Object.keys(e).sort()).toEqual(["available_on", "deposit", "headline", "lease_max", "rent", "sq_ft"]);
    expect(Object.keys(saleDraftErrors({ ...EMPTY_SALE, headline: "Brick home", price: "", year_built: "95" }))).toEqual(["price", "year_built"]);
  });
  it("the limits are the database's own", () => {
    const dir = join(process.cwd(), "supabase/migrations");
    const sql = readdirSync(dir).filter((f) => /rentals_listings\.sql$|homes_sale|rentals_sale/.test(f)).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    for (const [col, [lo, hi]] of Object.entries({ ...LISTING_LIMITS, lease_months: [0, 0] as const }).filter(([k]) => k !== "headline" && k !== "lease_months")) {
      expect(sql, col).toMatch(new RegExp(`${col}\\s+BETWEEN\\s+${lo}\\s+AND\\s+${hi}\\b`));
    }
    expect(sql).toMatch(/lease_months_min BETWEEN 1 AND 36/);
    expect(sql).toMatch(/char_length\(btrim\(headline\)\) BETWEEN 5 AND 80/);
  });
});

describe("showing and ending a listing (HOM-06, HOM-08)", () => {
  const ROW = { id: ID, kind: "rent", status: "draft", expires_at: null, headline: "Bright 2 bedroom", description: "", rent_cents: 120000, rent_frequency: "monthly", deposit_cents: null, beds: 2, baths: 1,
    sq_ft: null, available_on: "2027-01-01", lease_months_min: null, lease_months_max: null, pets: "ask", pet_rules: "", parking: "none", utilities_included: [], accepts_vouchers: "ask", accessibility: [], wording_flags: [], updated_at: "x" };
  it("Show saves the newer words first, and stops when a box can't be read", async () => {
    lib.fetchMyListing.mockResolvedValue(ROW);
    wrap(`/rentals/listings/${ID}/edit`);
    fireEvent.change(await screen.findByLabelText("Rent ($)"), { target: { value: "oops" } });
    expect(screen.getByText("You have changes that aren't saved yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save and show my listing" }));
    expect(await screen.findByText("Enter an amount like 1200 or 1,200.50.")).toBeTruthy();
    expect(lib.saveListing).not.toHaveBeenCalled();
    expect(lib.setListingStatus).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Rent ($)"), { target: { value: "1300" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and show my listing" }));
    await waitFor(() => expect(lib.setListingStatus).toHaveBeenCalledWith(ID, "live"));
    expect(lib.saveListing.mock.calls[0][2]).toMatchObject({ rent_cents: 130000 });
    expect(lib.saveListing.mock.invocationCallOrder[0]).toBeLessThan(lib.setListingStatus.mock.invocationCallOrder[0]);
  });
  it("marking it rented asks first", async () => {
    lib.fetchMyListing.mockResolvedValue({ ...ROW, status: "paused" });
    wrap(`/rentals/listings/${ID}/edit`);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as rented" }));
    expect(lib.setListingStatus).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Mark as rented" }));
    await waitFor(() => expect(lib.setListingStatus).toHaveBeenCalledWith(ID, "leased"));
  });
});

describe("the listing page (HOM-30, HOM-36)", () => {
  const L = { id: ID, kind: "rent", status: "live", expires_at: null, headline: "Bright 2 bedroom", description: "", rent_cents: 120000, rent_frequency: "monthly", deposit_cents: null, beds: 2, baths: 1, sq_ft: null,
    city: "Lafayette", zip_code: "70501", available_on: "2020-01-01", lease_months_min: 6, lease_months_max: 12, pets: "ask", pet_rules: "", parking: "none", utilities_included: [], accepts_vouchers: "ask",
    accessibility: [], is_mine: false, photo_refs: ["a.m.1", "b.m.1", "c.m.1"] };
  it("arrows and arrow keys go through every photo", async () => {
    lib.fetchListing.mockResolvedValue(L);
    wrap(`/rentals/listings/${ID}`);
    fireEvent.click(await screen.findByRole("button", { name: "Next photo" }));
    expect(screen.getByText("2 / 3")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("group", { name: "Photos" }), { key: "ArrowRight" });
    expect(screen.getByText("3 / 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next photo" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(3);
    // HOM-31: the page says how to go on.
    expect(screen.getByText(/Message the owner to set a viewing/)).toBeTruthy();
  });
  it("a failed read offers Try again; only a home that is really gone says so", async () => {
    lib.fetchListing.mockRejectedValue(new Error("offline"));
    const { unmount } = wrap(`/rentals/listings/${ID}`);
    expect(await screen.findByRole("button", { name: /try again/i })).toBeTruthy();
    expect(screen.queryByText("Not listed any more")).toBeNull();
    unmount();
    lib.fetchListing.mockResolvedValue(null);
    wrap(`/rentals/listings/${ID}`);
    expect(await screen.findByText("Not listed any more")).toBeTruthy();
  });
});

describe("Browse and saved homes (HOM-18, HOM-37)", () => {
  const home = (n: number) => ({ id: `h${n}`, headline: `Home ${n}`, rent_cents: 100000, rent_frequency: "monthly", beds: 1, baths: 1, sq_ft: null, available_on: "2020-01-01", city: "Lafayette", zip_code: "70501", photo_refs: [], is_mine: false });
  it("more than one page: Show more homes brings the rest, and only then is that everything", async () => {
    lib.fetchBrowseListings.mockImplementation(async (f: { offset: number }) => (f.offset === 0 ? Array.from({ length: 30 }, (_, i) => home(i)) : [home(29), home(30)]));
    wrap("/rentals", <HomesListings homes="rent" onKind={() => {}} />);
    const more = await screen.findByRole("button", { name: "Show more homes" });
    expect(screen.queryByTestId("browse-end-card")).toBeNull();
    fireEvent.click(more);
    expect(await screen.findByRole("link", { name: /Home 30/ })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /^Home \d+:/ })).toHaveLength(31);
    expect(screen.getByTestId("browse-end-card")).toBeTruthy();
  });
  it("saved homes that aren't listed now are said, and can be taken off", async () => {
    saved.ids = ["h1", "h2", "h3"];
    saved.list = [{ ...home(1), kind: "rent", sale_price_cents: null }];
    wrap("/rentals", <SavedHomes />);
    expect((await screen.findByText(/aren't listed right now/)).textContent).toBe("2 homes you saved aren't listed right now.");
    fireEvent.click(screen.getByRole("button", { name: "Take off my list" }));
    await waitFor(() => expect(saved.set).toHaveBeenCalledTimes(2));
    expect(saved.set.mock.calls.map((c) => c.join())).toEqual(["h2,false", "h3,false"]);
  });
});
