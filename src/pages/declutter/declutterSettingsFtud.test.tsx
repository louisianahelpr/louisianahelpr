/**
 * Declutter first-time-user audit 12-11 (~/.lh-shots/ftu-declutter-1211/findings.md), settings and tab row:
 * FTUD-185 "Choose a safe meeting spot" opens settings with Safe meeting spot ticked and the spot form open, "How
 *          buyers can get it" (Listing defaults) first, and Meet spots only while a meetup is offered.
 * FTUD-186 the police spot meetup times card says it is also porch pickup's hours while no pickup place is saved.
 * FTUD-187 Back asks first with a half-typed form (here a meet spot), not only with an unsaved Listing defaults change.
 * FTUD-188 Away mode has a row in settings, and the phone's tab row ends in the settings gear.
 * FTUD-189 the bundle discount sits under its own "for all your listings" heading, apart from the new-item defaults.
 * FTUD-190 the selected tab's one-line meaning shows under the row.
 * FTUD-191 the to-do count is IN the dot; Your listings' heading says how many are for sale.
 *
 * @mutate src/components/declutter/FirstSalePickup.tsx | settings?from=sell&focus=meetup | settings?from=sell
 * @mutate src/components/declutter/SellMeetupSpots.tsx | useState<Draft \| null>(startAdding ? | useState<Draft \| null>(false ?
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | tickMeetup && !base.handovers | false && !base.handovers
 * @mutate src/pages/declutter/DeclutterSettingsPage.tsx | {showSpots && <SellMeetupSpots | {true && <SellMeetupSpots
 * @mutate src/components/declutter/MeetupTimesCard.tsx | {porchToo && <p | {false && <p
 * @mutate src/components/declutter/SellMeetupSpots.tsx | useReportUnsaved("meet-spot", JSON.stringify(d) !== JSON.stringify(initial)); | useReportUnsaved("meet-spot", false);
 * @mutate src/pages/declutter/DeclutterSettingsPage.tsx | <AwayCard userId={user.id} /> | {null}
 * @mutate src/components/declutter/DeclutterHomeView.tsx | tabs={phoneTabs(tabDefs, view)} end={<SectionSettingsButton settings={DECLUTTER_SETTINGS} />} /> | tabs={phoneTabs(tabDefs, view)} />
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | data-defaults-all-listings="" | data-x=""
 * @mutate src/components/sections/SectionTabs.tsx | if (!selectedHint) return row; | return row;
 * @mutate src/components/sections/SectionTabs.tsx | text-white">{o.count}</span> | text-white" />
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx | title={searching ? t("decl.sl.yours") : t("decl.sl.yoursN", { n: liveListingCount(all) })} | title={t("decl.sl.yours")}
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DeclutterSettingsPage from "@/pages/declutter/DeclutterSettingsPage";
import { SectionTabs } from "@/components/sections/SectionTabs";

const answers: Record<string, unknown> = {};

vi.mock("@/components/declutter/SellerAddressField", () => ({ SellerAddressField: () => <input aria-label="address" /> }));
vi.mock("@/lib/declutter/confirmSpot", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/confirmSpot")>()), fetchUnconfirmedSpots: async () => [] }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()), fetchSellerDefaults: async () => answers.defaults }));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/sellerDelivery")>()), fetchMySellerDelivery: async () => null }));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyPickupWindows: async () => [], fetchMyItems: async () => [], fetchMyAway: async () => null }));
vi.mock("@/lib/declutter/meetup", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/meetup")>()), fetchMyMeetupSpots: async () => answers.spots, fetchMeetupSuggestions: async () => [] }));
vi.mock("@/lib/declutter/lastSetup", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/lastSetup")>()), fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/porchPlaces")>()), fetchMyPorchPlaces: async () => answers.places }));

const BASE = { keepUp: true, acceptsOffers: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null };
const PLACE = { id: "p1", label: "Home", address: "1 Oak St, Lafayette", area: "Lafayette", lat: 30, lng: -92, windows: [], weekdays: null };

function open(url = "/declutter/settings") {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <DeclutterSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.assign(answers, { defaults: { ...BASE, handovers: ["porch"] }, spots: [], places: [] });
});

describe("FTUD-185: the safe meeting spot link lands ready to add", () => {
  it("the first listing's link asks for it", () => {
    const src = readFileSync(join(__dirname, "..", "..", "components", "declutter", "FirstSalePickup.tsx"), "utf8");
    expect(src).toContain('to="/declutter/settings?from=sell&focus=meetup"');
  });

  it("opens with Safe meeting spot ticked, the spot form open, and How buyers can get it first", async () => {
    open("/declutter/settings?from=sell&focus=meetup");
    await screen.findByTestId("declutter-settings");
    const tile = await screen.findByRole("checkbox", { name: /safe meeting spot/i });
    expect(tile.getAttribute("data-state")).toBe("checked");
    expect(within(screen.getByTestId("sell-meetup-spots")).getByPlaceholderText(/bank parking lot/i)).toBeTruthy();
    const defaults = document.querySelector("[data-listing-defaults]")!;
    const places = document.querySelector("[data-porch-places-card]")!;
    expect(defaults.compareDocumentPosition(places) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("without a meetup offered and no spots saved, Meet spots stays out of the way", async () => {
    open();
    await screen.findByTestId("declutter-settings");
    await screen.findByText("How buyers can get it");
    expect(screen.queryByTestId("sell-meetup-spots")).toBeNull();
  });
});

describe("FTUD-186: meetup times say they are porch hours too while no place is saved", () => {
  it("shows the line with no places, and not with one", async () => {
    answers.defaults = { ...BASE, handovers: ["porch", "meetup"] };
    const first = open();
    await screen.findByTestId("declutter-settings");
    await waitFor(() => expect(document.querySelector("[data-meetup-times-porch-too]")).not.toBeNull());
    first.unmount();
    answers.places = [PLACE];
    open();
    await screen.findByTestId("declutter-settings");
    await waitFor(() => expect(document.querySelector("[data-meetup-times-card]")).not.toBeNull());
    expect(document.querySelector("[data-meetup-times-porch-too]")).toBeNull();
  });
});

describe("FTUD-187: Back asks first with a half-typed form", () => {
  it("a typed meet spot name holds Back", async () => {
    answers.defaults = { ...BASE, handovers: ["porch", "meetup"] };
    open("/declutter/settings?focus=meetup");
    await screen.findByTestId("declutter-settings");
    const name = await screen.findByPlaceholderText(/bank parking lot/i);
    fireEvent.change(name, { target: { value: "Library lot" } });
    fireEvent.click(screen.getAllByRole("button", { name: /back/i })[0]);
    expect(await screen.findByText("Something you typed on this page isn't saved yet.")).toBeTruthy();
  });
});

describe("FTUD-188 / FTUD-189: Away mode row, and the bundle discount apart", () => {
  it("settings has Away mode, and the bundle discount sits under its own all-listings heading", async () => {
    open();
    await screen.findByTestId("declutter-settings");
    expect(await screen.findByRole("region", { name: "Away mode" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Away mode" })).toBeTruthy(); // the index chip
    const all = document.querySelector("[data-defaults-all-listings]")!;
    expect(all).not.toBeNull();
    expect(all.textContent).toContain("For all your listings, also ones already for sale");
    await waitFor(() => expect(all.querySelector("[data-bundle-card]")).not.toBeNull());
  });

  it("the phone's tab row ends in the settings gear", () => {
    const src = [readFileSync(join(__dirname, "..", "..", "components", "declutter", "DeclutterHomeView.tsx"), "utf8"), readFileSync(join(__dirname, "..", "..", "components", "declutter", "DeclutterMyListingsView.tsx"), "utf8")].join("\n");
    const phoneTabs = src.split("\n").filter((l) => l.trim().startsWith("tabs: <SectionTabs"));
    expect(phoneTabs.length).toBe(1);
    expect(phoneTabs[0]).toContain("end={<SectionSettingsButton settings={DECLUTTER_SETTINGS} />}");
  });
});

describe("FTUD-190 / FTUD-191: the tab row", () => {
  const tabs = [
    { value: "selling", label: "Selling", quiet: 3, count: 2, countAsDot: true, hint: "Your listings and offers" },
    { value: "deliver", label: "Deliver", hint: "Drop off items for neighbors and get paid." },
  ];
  it("shows the selected tab's meaning under the row", () => {
    render(<SectionTabs label="Declutter" value="deliver" onChange={() => {}} tabs={tabs} showHint />);
    expect(document.querySelector("[data-tab-hint]")?.textContent).toBe("Drop off items for neighbors and get paid.");
  });
  it("puts the to-do count in the dot", () => {
    render(<SectionTabs label="Declutter" value="selling" onChange={() => {}} tabs={tabs} />);
    expect(screen.getByTestId("tab-todo-dot").textContent).toBe("2");
  });
  it("Your listings' heading carries the for-sale count", () => {
    const src = [readFileSync(join(__dirname, "..", "..", "components", "declutter", "DeclutterHomeView.tsx"), "utf8"), readFileSync(join(__dirname, "..", "..", "components", "declutter", "DeclutterMyListingsView.tsx"), "utf8")].join("\n");
    expect(src).toContain('t("decl.sl.yoursN", { n: liveListingCount(all) })');
  });
});
