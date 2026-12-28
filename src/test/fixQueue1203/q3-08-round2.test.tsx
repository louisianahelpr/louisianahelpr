/**
 * Fix queue 12-03, packet Q3-08, second round (12-09): the Homes Browse findings and the gift guides menu.
 * One test per finding, each named by its id.
 *
 * @mutate src/components/rentals/listings/RentBrowse.tsx | : t(preview ? (buy ? "homes.empty.previewSale" : "homes.empty.previewRent") : buy ? "homes.empty.newSale" : "homes.empty.newRent") | : `No ${kind.noun} match yet. New homes show up here as owners list them.`
 * @mutate src/components/rentals/listings/RentBrowse.tsx | ) : preview && !buy && !city ? ( | ) : false ? (
 * @mutate src/components/rentals/RentalsHomeView.tsx | title={t("nav.homes")} subtitle={subtitle} tabs={tabs} globalSearch={false} | title={t("nav.homes")} tabs={tabs} globalSearch={false}
 * @mutate src/lib/i18n/enRentalsGate.ts | "Houses and apartments from local owners in Louisiana. Free to browse." | ""
 * @mutate src/pages/info/giftGuides/GiftGuidesSidebar.tsx | <span className="gg-side-sub" data-gift-side-holiday-hub-sub="">{G.sideHolidayHubSub}</span> |
 * @mutate src/pages/info/giftGuides/GiftGuidesSidebar.tsx | <span className="gg-side-n" title={G.sideCount(n, noun === "gifts")}> | <span className="gg-side-n">
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-fold>details>summary{position:absolute; | .gg-fold>details>summary{
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enCreateSheets } from "@/lib/i18n/enCreateSheets";
import { esCreateSheets } from "@/lib/i18n/esCreateSheets";

const st = vi.hoisted(() => ({ preview: false }));
vi.mock("@/components/sections/ExploreSwitcher", () => ({ useSectionPreview: () => st.preview }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/lib/rentals/savedHomes", () => ({
  fetchSavedHomeIds: async () => new Set<string>(),
  setSavedHome: async (_id: string, saved: boolean) => saved,
  fetchSavedListings: async () => [],
}));
vi.mock("@/lib/rentals/listings", () => ({
  fetchBrowseListings: async () => [],
  fetchBrowseSaleListings: async () => [],
  fetchMyListings: async () => [],
  listingPhotoUrl: (p: string) => `https://cdn.test/${p}`,
}));

import { HomesListings } from "@/components/rentals/listings/RentBrowse";
import { HomesSubtitle } from "@/components/rentals/rentalsUi";
import { GiftGuidesMenu } from "@/pages/info/giftGuides/GiftGuidesSidebar";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";

const code = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/rentals"]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  st.preview = false;
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q3-08 round 2", () => {
  it("V-479: a tester's empty Homes Browse says Homes isn't open to everyone yet and offers Add a property, never 'match yet'", async () => {
    st.preview = true;
    wrap(<HomesListings homes="rent" onKind={() => undefined} />);
    expect(await screen.findByText(/Homes isn't open to everyone yet, so no homes for rent are listed/)).toBeTruthy();
    expect(screen.queryByText(/match yet/)).toBeNull();
    const add = screen.getByRole("link", { name: "Add a property" });
    expect(add.getAttribute("href")).toBe("/rentals?tab=own&add=1");
  });

  it("V-479: an empty Homes Browse open to everyone says new homes show up as local owners list them (not a search miss), and has no Add button", async () => {
    wrap(<HomesListings homes="rent" onKind={() => undefined} />);
    expect(await screen.findByText("New homes for rent show up here as local owners list them.")).toBeTruthy();
    expect(screen.queryByText(/match yet/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Add a property" })).toBeNull();
  });

  it("V-479: Buy in a tester's Homes says why it is empty, with no Add a property (that adds a rental)", async () => {
    st.preview = true;
    wrap(<HomesListings homes="buy" onKind={() => undefined} />);
    expect(await screen.findByText("Homes isn't open to everyone yet, so no homes for sale are listed.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Add a property" })).toBeNull();
  });

  it("V-480: Homes Browse has a line under its title saying what Homes is, in English and Spanish", async () => {
    const { unmount } = render(<HomesSubtitle />);
    expect(screen.getByText("Houses and apartments from local owners in Louisiana. Free to browse.").className).toContain("text-ds-13");
    unmount();
    setLang("es");
    await ensureLangLoaded();
    render(<HomesSubtitle />);
    expect(screen.getByText("Casas y apartamentos de dueños locales en Luisiana. Ver es gratis.")).toBeTruthy();
    expect(code("src/components/rentals/RentalsHomeView.tsx")).toContain('title={t("nav.homes")} subtitle={subtitle} tabs={tabs} globalSearch={false}');
    expect(code("src/components/rentals/RentalsHomeView.tsx")).toContain("const subtitle = <HomesSubtitle />;");
  });

  it("V-541: the guides menu says what Holiday Hub is, names its numbers on hover, keeps the counts in one column, and has no '25 Days sponsors' row", () => {
    const box = render(<MemoryRouter><GiftGuidesMenu active={null} wishList /></MemoryRouter>).container;
    const hub = box.querySelector("[data-gift-side-holiday-hub]")!.closest("li")!;
    expect(hub.querySelector("[data-gift-side-holiday-hub-sub]")?.textContent).toBe("Around Louisiana");
    // V-029/V-036: the row carries the footer's own words, so one page has one name.
    expect(hub.textContent).toContain("Holiday lights & events");
    const her = box.querySelector("a[href='/gift-guides/her'] .gg-side-n");
    expect(her?.getAttribute("title")).toMatch(/^\d+ gifts$/);
    expect(box.textContent).not.toContain("25 Days sponsors");
    expect(GIFT_GUIDES_CSS).toMatch(/\.gg-side-n\{[^}]*min-width:32px;text-align:right/);
    expect(GIFT_GUIDES_CSS).toContain(".gg-fold>details>summary{position:absolute;");
  });

  it("FTU-0167: the Create sheet's buying button says what it does ('Post a Wanted' was jargon), in English and Spanish", () => {
    expect(enCreateSheets["cs.postWanted"]).toBe("Post what you're looking for");
    expect(esCreateSheets["cs.postWanted"]).not.toMatch(/Wanted/);
    expect(code("src/components/create/CreateSheet.tsx")).toContain('t("cs.postWanted")');
  });
});
