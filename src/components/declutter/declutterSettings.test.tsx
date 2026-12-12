/**
 * /declutter/settings (owner 2026-10-30: a settings gear like Jobs): pickup places, then listing defaults on the
 * account (with the bundle discount and, under the "I'll deliver" tick, the delivery terms; owner 2026-10-31), then a
 * way to the Declutter notifications.
 * The gear itself and Selling's one row: sellingDash.test.tsx.
 *
 * @mutate src/App.tsx |       <Route path="/declutter/settings" element= |       <Route path="/declutter/settings-old" element=
 * @mutate src/pages/declutter/DeclutterSettingsPage.tsx |             <MeetupTimesCard userId={user.id} />\n |             <MeetupTimesCard userId={user.id} />\n            <section aria-label="Pickup times" />\n
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |   const delivering = sellerDeliveryOpen && draft.handovers.includes("seller_delivery"); |   const delivering = sellerDeliveryOpen;
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | {delivering && <SellerDeliveryDetails bind={{ ref: deliverySave, onState: onDeliveryState }} />} |
 * @mutate src/components/declutter/SellerDeliverySettings.tsx |       {!embedded && (\n      <div className="flex items-center justify-between gap-3"> |       {(\n      <div className="flex items-center justify-between gap-3">
 * @mutate src/components/declutter/SellerDeliverySettings.tsx |   const [enabled, setEnabled] = useState(embedded ? true : current.enabled); |   const [enabled, setEnabled] = useState(current.enabled);
 * Audit 11-10 F344: with no place saved, the card says which area and times new listings use now.
 * @mutate src/components/declutter/SellPorchPlaces.tsx |   const noPlaces = card && Array.isArray(mine.data) && mine.data.length === 0; |   const noPlaces = false;
 * @mutate src/components/declutter/SellPorchPlaces.tsx | t("lp.pp.nowLast", { area: lastArea, hours: placeHoursLine(usual, null) }) | t("lp.pp.nowEach", { hours: placeHoursLine(usual, null) })
 * @mutate src/pages/declutter/DeclutterSettingsPage.tsx |             <SellPorchPlaces card />\n |
 * @mutate src/components/declutter/SellPorchPlaces.tsx |     return card ? inCard(<><span className="block text-ds-13 font-semibold">{t("lp.pp.title")}</span><span className="block text-ds-11 text-muted-foreground">{t("lp.f.loading")}</span></>) : null; |     return null;
 * @mutate src/components/declutter/SellPorchPlaces.tsx | (card\n    ? <section className="rounded-[20px] border border-border bg-card p-4" aria-label={t("lp.pp.title")} data-porch-places-card="">{body}</section>\n    : body) | body
 * @mutate src/pages/declutter/DeclutterSettingsPage.tsx |             to="/profile?tab=notifications&show=declutter"\n |             to="/profile?tab=notifications"\n
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | setWays={(w) => change({ handovers: w })} onSettingsPage /> | setWays={(w) => change({ handovers: w })} />
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |   if (saved.isError) return <ErrorState variant="inline" title={t("lp.ld.loadFail")} body={declutterErrorMessage(saved.error)} onRetry={() => void saved.refetch()} />;\n |
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |       if (!done) {\n        toast.error(t("lp.ld.saveFail"));\n        return;\n      }\n |
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | disabled={save.isPending \|\| noWay \|\| !unsaved \|\| offUnanswered \|\| deliveryBlocked} | disabled={save.isPending \|\| !unsaved \|\| offUnanswered \|\| deliveryBlocked}
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | return [...new Set([...FLOOR_CHOICES, current])].sort | return [...FLOOR_CHOICES].sort
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |       qc.setQueryData<SellerDefaults>(["declutter", "seller-defaults", userId], draft);\n      void qc.invalidateQueries({ queryKey: ["declutter", "seller-defaults", userId] });\n |
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx | const shown = SELLER_WAYS.filter((w) => w !== "seller_delivery" \|\| sellerDeliveryOpen); | const shown = SELLER_WAYS;
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |   useLeaveWarning(unsaved && !save.isPending);\n |
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |     if (pending.current) toast( |     if (false) toast(
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |     if (!unsaved) return;\n |
 * Walk 3 DS3-16 (12-1): Back with an unsaved Listing defaults change asks before leaving.
 * @mutate src/pages/declutter/DeclutterSettingsPage.tsx | onBack={anyUnsaved ? () => setConfirmLeave(true) : undefined}> | >
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |   useEffect(() => { onUnsaved?.(unsaved); return () => onUnsaved?.(false); }, [unsaved, onUnsaved]); |   useEffect(() => { onUnsaved?.(false); }, [unsaved, onUnsaved]);
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { SellerDefaults } from "@/lib/declutter/sellerDefaults";
import DeclutterSettingsPage from "@/pages/declutter/DeclutterSettingsPage";
import { SellPorchPlaces } from "@/components/declutter/SellPorchPlaces";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const state = {
  saved: null as SellerDefaults | null,
  readError: false,
  saveResult: true,
  saves: [] as SellerDefaults[],
  places: [] as unknown[] | "not_deployed",
  windows: [] as { weekday: number; starts_local: string; ends_local: string }[],
  features: { declutter: true, declutter_seller_delivery: true } as Record<string, boolean>,
};

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => !!state.features[k], useFeatureStatus: (k: string) => ({ on: !!state.features[k], settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()),
  fetchSellerDefaults: async () => {
    if (state.readError) throw new Error("offline");
    return state.saved;
  },
  saveSellerDefaults: async (_u: string, d: SellerDefaults) => {
    state.saves.push(d);
    if (state.saveResult) state.saved = d;
    return state.saveResult;
  },
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/sellerDelivery")>();
  return { ...real, fetchMySellerDelivery: async () => ({ enabled: false, rate_cents: null, free_over_cents: null, radius_miles: 10, windows: [], days_off: [], items_off: [], rules: real.SELLER_DELIVERY_RULES }) };
});
// One mock of the module (a second vi.mock of the same path replaces the first). LEAD-OFFERS-CHOICE: fetchMyItems is
// the listings the "for all my listings" row counts (none here, so it stays hidden).
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyPickupWindows: async () => state.windows, fetchMyItems: async () => [], fetchMyAway: async () => null }));
// B110: the seller's own meet spots card reads its list and the suggestions (none here).
vi.mock("@/lib/declutter/meetup", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/meetup")>()), fetchMyMeetupSpots: async () => [], fetchMeetupSuggestions: async () => [] }));
// F344: the last listing's area, the one a new listing uses while no place is saved (useSavedPickup's read).
vi.mock("@/lib/declutter/lastSetup", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/lastSetup")>()), fetchLastSetup: async () => lastSetup.value }));
const lastSetup = { value: null as unknown };
// FTU-0850: no pickup spot is waiting to be confirmed here (src/test/fixQueue1203/own-3.test.tsx covers one that is).
vi.mock("@/lib/declutter/confirmSpot", async (orig) => ({ ...(await orig<object>()), fetchUnconfirmedSpots: async () => [] }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/porchPlaces")>()), fetchMyPorchPlaces: async () => state.places }));

function open() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/declutter/settings"]}>
        <DeclutterSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const save = () => screen.findByRole("button", { name: "Save" });
const radio = (group: string, name: string) => within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name });

beforeEach(() => {
  state.saved = null;
  state.readError = false;
  state.saveResult = true;
  state.saves = [];
  state.places = [];
  state.windows = [];
  lastSetup.value = null;
  state.features = { declutter: true, declutter_seller_delivery: true };
  vi.mocked(toast).mockClear();
  vi.mocked(toast.error).mockClear();
});

const DROPS_ON: SellerDefaults = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: true };

describe("Declutter settings", () => {
  it("is a route, declared before the item page", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    const at = app.indexOf('<Route path="/declutter/settings" element=');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(app.indexOf('<Route path="/declutter/item/:id" element='));
  });

  it("holds the five areas, the notifications row going to the Notifications screen", async () => {
    open();
    await save();
    for (const name of ["Listing defaults", "Notifications"]) expect(screen.getByRole("region", { name })).toBeInTheDocument();
    // LEAD-BUNDLE-DROPDOWN / LEAD-DELIVER-TWICE (owner 2026-10-31): no "Delivery and bundles" section, no "I can deliver" row.
    expect(screen.queryByRole("region", { name: /^Delivery/ })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your delivery" })).toBeNull();
    expect(screen.queryByText("I can deliver")).toBeNull();
    // LEAD-PLACE-TIMES (owner 2026-10-31): no separate Pickup times card; each pickup place has its own hours.
    expect(screen.queryByRole("region", { name: "Pickup times" })).toBeNull();
    expect(await screen.findByRole("group", { name: "Bundle discount" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Declutter notifications/ })).toHaveAttribute("href", "/profile?tab=notifications&show=declutter");
  });

  it("the I'll deliver tile points nowhere: its price and times open under it while ticked, with no switch of their own", async () => {
    open();
    const box = await screen.findByRole("checkbox", { name: "I'll deliver" });
    const tile = box.closest("label")!;
    expect(tile.textContent).not.toContain("I can deliver");
    expect(tile.textContent).not.toContain("in Declutter settings");
    if (box.getAttribute("aria-checked") === "true") fireEvent.click(box);
    expect(screen.queryByRole("group", { name: "Your delivery price and times" })).toBeNull();
    fireEvent.click(box);
    const details = await screen.findByRole("group", { name: "Your delivery price and times" });
    expect(within(details).getByRole("radiogroup", { name: "Your delivery price, per order" })).toBeInTheDocument();
    expect(within(details).getByText("When you can deliver")).toBeInTheDocument();
    // FTUD-27: the page's one Save saves the price and times too; the form has no Save of its own.
    expect(within(details).queryByRole("button", { name: "Save delivery" })).toBeNull();
    expect(within(details).queryByRole("switch", { name: "Offer delivery to buyers" })).toBeNull();
    expect(within(details).queryByRole("button", { name: "Cancel" })).toBeNull();
    fireEvent.click(box);
    expect(screen.queryByRole("group", { name: "Your delivery price and times" })).toBeNull();
  });

  it("no saved row: shows the app's defaults; Save stays off until something changes, then saves exactly the choices", async () => {
    open();
    const button = await save();
    expect(button).toBeDisabled();
    // FTUD-85 (M4): price drops start off; turning them on shows the choices at the app's defaults.
    expect(screen.queryByRole("radiogroup", { name: "How much each evening" })).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: /Lower the price/ }));
    expect(radio("How much each evening", "5%")).toHaveAttribute("aria-checked", "true");
    expect(radio("Lowest price (part of your asking price)", "50%")).toHaveAttribute("aria-checked", "true");
    // Q2571 (audit 1102a): the five % chips are the compact size, so they fit one row of a 375 card ("75%" wrapped alone).
    // @mutate src/components/declutter/DeclutterListingDefaults.tsx | value={String(draft.floorPct)} onChange={(v) => change({ floorPct: Number(v) })} compact /> | value={String(draft.floorPct)} onChange={(v) => change({ floorPct: Number(v) })} />
    // @mutate src/components/declutter/DeclutterSellSteps.tsx | className={compact ? "px-3" : undefined}> | className={undefined}>
    for (const group of ["Lowest price (part of your asking price)", "How much each evening"]) {
      const chips = within(screen.getByRole("radiogroup", { name: group })).getAllByRole("radio");
      expect(chips.length).toBeGreaterThan(3);
      for (const c of chips) expect(c.className.split(/\s+/), `${group} ${c.textContent}`).toContain("px-3");
    }
    fireEvent.click(radio("How much each evening", "15%"));
    fireEvent.click(radio("Lowest price (part of your asking price)", "60%"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Safe meeting spot" }));
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await vi.waitFor(() => expect(state.saves).toHaveLength(1));
    expect(state.saves[0]).toEqual({ keepUp: true, drops: true, dropPct: 15, floorPct: 60, freeAfterDays: null, handovers: ["porch", "meetup"], acceptsOffers: true });
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("Listing defaults saved."));
    // Saved: what shows is now the saved row, and there is nothing left to save.
    await vi.waitFor(() => expect(button).toBeDisabled());
    expect(radio("How much each evening", "15%")).toHaveAttribute("aria-checked", "true");
  });

  it("a saved row shows as saved, including a lowest price share that is not one of the everyday choices", async () => {
    state.saved = { keepUp: false, drops: true, dropPct: 10, floorPct: 53, freeAfterDays: 14, handovers: ["meetup"], acceptsOffers: true };
    open();
    await save();
    expect(radio("How much each evening", "10%")).toHaveAttribute("aria-checked", "true");
    expect(radio("Lowest price (part of your asking price)", "53%")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("checkbox", { name: "Safe meeting spot" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Porch pickup" })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Keep it up until it sells" })).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: /make it free after/i })).toHaveValue("14");
  });

  it("turning drops off hides its choices and is saved", async () => {
    state.saved = DROPS_ON; // FTUD-85: drops start off, so these edits begin from a saved row with drops on.
    open();
    const button = await save();
    fireEvent.click(screen.getByRole("switch", { name: /Lower the price/ }));
    expect(screen.queryByRole("radiogroup", { name: "How much each evening" })).toBeNull();
    fireEvent.click(button);
    await vi.waitFor(() => expect(state.saves[0]?.drops).toBe(false));
  });

  // LEAD-OFFERS-CHOICE (owner 2026-10-31): the default for a new listing.
  // @mutate src/components/declutter/DeclutterListingDefaults.tsx | onCheckedChange={(v) => change({ acceptsOffers: v === true })} | onCheckedChange={() => {}}
  // @mutate src/components/declutter/DeclutterListingDefaults.tsx |  a.keepUp === b.keepUp && a.acceptsOffers === b.acceptsOffers && |  a.keepUp === b.keepUp &&
  it("Accept offers is on with nothing saved; turning it off says Buy now only and is saved", async () => {
    open();
    const button = await save();
    const offers = screen.getByRole("switch", { name: /Accept offers/ });
    expect(offers).toHaveAttribute("aria-checked", "true");
    fireEvent.click(offers);
    expect(screen.getByText(/Buyers pay your price with Buy now; no offers\./)).toBeInTheDocument();
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await vi.waitFor(() => expect(state.saves[0]?.acceptsOffers).toBe(false));
  });

  it("with no way ticked Save is off and says why", async () => {
    open();
    const button = await save();
    fireEvent.click(screen.getByRole("checkbox", { name: "Porch pickup" }));
    expect(button).toBeDisabled();
    expect(screen.getByText("Tick at least one way buyers can get it.")).toBeInTheDocument();
  });

  // Q2574 (audit 1102a): Browse's gear opens this page; the seller setup is one block headed Selling that says where
  // the notifications are, and Notifications stands outside it.
  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx |           <SectionHeading title={t("dset.selling")} /> |           {null}
  // Audit 11-10 F346: the pointer line became a short index whose links reach each section, Notifications included.
  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | document.querySelector(INDEX_TARGET[name] ?? `section[aria-label="${t(INDEX_LABEL[name])}"]`)?.scrollIntoView | document.querySelector(`[data-none="${name}"]`)?.scrollIntoView
  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | const SETTINGS_INDEX = ["Listing defaults", "Pickup places", "Meet spots", "Meetup times", "Away mode", "Notifications"] as const; | const SETTINGS_INDEX = ["Pickup places", "Listing defaults"] as const;
  // Area 06b L6: Meet spots has its chip too, and it reaches the Meet spots card.
  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | const SETTINGS_INDEX = ["Listing defaults", "Pickup places", "Meet spots", "Meetup times", "Away mode", "Notifications"] as const; | const SETTINGS_INDEX = ["Listing defaults", "Pickup places", "Meetup times", "Away mode", "Notifications"] as const;
  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | { "Meet spots": '[data-testid="sell-meetup-spots"]', "Meetup times": | { "Meetup times":
  it("Q2574: the seller setup is headed Selling and points a buyer to the notifications", async () => {
    // FTUD-185: Meet spots (and its chip) show only while a meetup is offered.
    state.saved = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch", "meetup"], acceptsOffers: true };
    open();
    await screen.findByRole("button", { name: "Add your pickup address" });
    const selling = screen.getByRole("region", { name: "Selling" });
    expect(within(selling).getByRole("heading", { level: 2, name: "Selling" })).toBeInTheDocument();
    expect(screen.queryByText("Notifications for buying and selling are at the end.")).toBeNull();
    const index = within(selling).getByRole("navigation", { name: "On this page" });
    const scrolled: Element[] = [];
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { scrolled.push(this); });
    for (const name of ["Your pickup addresses", "Safe meeting spots", "Listing defaults", "Notifications"]) {
      fireEvent.click(within(index).getByRole("button", { name }));
      expect(scrolled[scrolled.length - 1]).toBe(screen.getByRole("region", { name }));
    }
    spy.mockRestore();
    for (const name of ["Your pickup addresses", "Listing defaults"]) expect(within(selling).getByRole("region", { name })).toBeInTheDocument();
    expect(selling.contains(screen.getByRole("region", { name: "Notifications" }))).toBe(false);
  });

  // Audit 11-20 night Low 6: the page's own words in Spanish; each chip still scrolls to its section.
  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | <section className="space-y-2" aria-label={t("dset.notifications")}> | <section className="space-y-2" aria-label="Notifications">
  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | >{t(INDEX_LABEL[name])}</Button> | >{name}</Button>
  it("Low 6: in Spanish the page reads Spanish and every chip finds its section", async () => {
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    try {
      state.saved = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch", "meetup"], acceptsOffers: true };
      open();
      await waitFor(() => expect(document.querySelector("[data-settings-index]")).not.toBeNull());
      expect(screen.getByRole("heading", { level: 1, name: "Ajustes de Declutter" })).toBeInTheDocument();
      const selling = screen.getByRole("region", { name: "Vendiendo" });
      expect(within(selling).getByRole("heading", { level: 2, name: "Vendiendo" })).toBeInTheDocument();
      const index = within(selling).getByRole("navigation", { name: "En esta página" });
      expect(within(index).queryByRole("button", { name: "Notifications" })).toBeNull();
      const targets: Array<[string, () => Element | null]> = [
        ["Sus direcciones de recogida", () => document.querySelector("[data-porch-places-card]")],
        ["Lugares de encuentro seguros", () => document.querySelector('[data-testid="sell-meetup-spots"]')],
        ["Valores iniciales de anuncio", () => screen.getByRole("region", { name: "Valores iniciales de anuncio" })],
        ["Notificaciones", () => screen.getByRole("region", { name: "Notificaciones" })],
      ];
      const scrolled: Element[] = [];
      const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { scrolled.push(this); });
      for (const [name, target] of targets) {
        const before = scrolled.length;
        fireEvent.click(within(index).getByRole("button", { name }));
        expect(scrolled.length, name).toBe(before + 1);
        expect(scrolled[scrolled.length - 1], name).toBe(target());
      }
      spy.mockRestore();
      expect(screen.getByText("Notificaciones de Declutter")).toBeInTheDocument();
      expect(screen.getByText("Elija qué avisos recibe sobre compras y ventas")).toBeInTheDocument();
      expect(screen.queryByText("Declutter notifications")).toBeNull();
      await waitFor(() => expect(document.title).toBe("Ajustes de Declutter — Helpr"));
    } finally {
      __resetLangForTests();
    }
  });

  it("pickup places have their own card, right after How buyers can get it (Listing defaults, FTUD-185)", async () => {
    state.saved = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch", "meetup"], acceptsOffers: true };
    open();
    await screen.findByRole("button", { name: "Add your pickup address" });
    const card = screen.getByRole("region", { name: "Your pickup addresses" });
    expect(card.previousElementSibling).toBe(screen.getByRole("region", { name: "Listing defaults" }));
    // B110: the seller's own meet spots come next.
    expect(card.nextElementSibling).toBe(await screen.findByRole("region", { name: "Safe meeting spots" }));
    expect(card.tagName).toBe("SECTION");
  });

  it("F344: with no place saved, the card says the area and times new listings use now; none of it once a place is saved", async () => {
    // V-241 (fix queue 1203 Q1-10): the times are the seller's SAVED ones; with none saved the line says so (below).
    state.windows = [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }];
    lastSetup.value = { itemId: "i1", areaLabel: "Lafayette", ways: ["porch"], pickup: null };
    const first = open();
    const now = await waitFor(() => {
      const el = document.querySelector("[data-pickup-now]");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(now.textContent).toBe("Your listings use Lafayette, Sat 9:00 AM–12:00 PM (from your last listing).");
    first.unmount();
    lastSetup.value = null;
    const second = open();
    await waitFor(() => expect(document.querySelector("[data-pickup-now]")?.textContent).toBe("Right now, buyers pick up at the address on each listing, Sat 9:00 AM–12:00 PM."));
    second.unmount();
    state.windows = [];
    const third = open();
    await waitFor(() => expect(document.querySelector("[data-pickup-now]")?.textContent).toBe("No pickup times yet. You pick them on your first listing, or add a pickup address below."));
    third.unmount();
    state.places = [{ id: "p1", label: "Porch", address: "1 Main St, Lafayette, LA", area: "Lafayette", lat: 30.2, lng: -92, weekdays: [6], windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }], position: 0 }];
    open();
    await screen.findByText("Porch");
    expect(document.querySelector("[data-pickup-now]")).toBeNull();
  });

  it("while the places read, the card's row holds its spot, and the page keeps its bones (one paint, Q169)", async () => {
    state.places = new Promise(() => undefined) as unknown as unknown[];
    // The page waits for the places with every other card (declutterSettingsOnePaint.test.tsx): no card shows yet.
    open();
    await screen.findByText("Loading your settings");
    expect(screen.queryByRole("region", { name: "Safe meeting spots" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your pickup addresses" })).toBeNull();
    // The card on its own still brings its row while it reads.
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SellPorchPlaces card />
      </QueryClientProvider>,
    );
    const card = await screen.findByRole("region", { name: "Your pickup addresses" });
    expect(card.textContent).toBe("Your pickup addressesLoading…");
  });

  it("no card at all before the places are on the server", async () => {
    state.places = "not_deployed";
    open();
    await save();
    await screen.findByRole("group", { name: "Bundle discount" });
    expect(screen.queryByRole("region", { name: "Your pickup addresses" })).toBeNull();
  });

  it("a stored Helpr delivery tick is dropped, and I'll deliver is not offered while its switch is off", async () => {
    state.saved = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["delivery", "seller_delivery", "porch"], acceptsOffers: true };
    state.features.declutter_seller_delivery = false;
    open();
    const button = await save();
    expect(screen.queryByRole("checkbox", { name: "Helpr delivery" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "I'll deliver" })).toBeNull();
    // A hidden way alone is not a way a buyer can use: the note shows with porch unticked.
    fireEvent.click(screen.getByRole("checkbox", { name: "Porch pickup" }));
    expect(button).toBeDisabled();
    expect(screen.getByText("Tick at least one way buyers can get it.")).toBeInTheDocument();
  });

  it("a failed read shows the retry, never the defaults with a Save that would write over the real choices", async () => {
    state.readError = true;
    open();
    expect(await screen.findByText("We couldn't load your listing defaults.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("a save that did not happen says so and keeps the edit", async () => {
    state.saveResult = false;
    state.saved = DROPS_ON; // FTUD-85: drops start off, so these edits begin from a saved row with drops on.
    open();
    const button = await save();
    fireEvent.click(radio("How much each evening", "20%"));
    fireEvent.click(button);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("We couldn't save your listing defaults yet. Try again in a little while."));
    expect(toast).not.toHaveBeenCalled();
    expect(radio("How much each evening", "20%")).toHaveAttribute("aria-checked", "true");
    expect(button).toBeEnabled();
  });

  // NIGHT-SET-Declutterse-8: edits were lost without a word on leaving.
  it("an edit not saved says so, a closing tab asks first, and leaving says it wasn't saved", async () => {
    state.saved = DROPS_ON; // FTUD-85: drops start off, so these edits begin from a saved row with drops on.
    const view = open();
    await save();
    expect(screen.queryByText("Not saved yet. Tap Save to keep these.")).toBeNull();
    const untouched = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(untouched);
    expect(untouched.defaultPrevented).toBe(false);
    fireEvent.click(radio("How much each evening", "20%"));
    expect(screen.getByText("Not saved yet. Tap Save to keep these.")).toBeInTheDocument();
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    view.unmount();
    expect(toast).toHaveBeenCalledWith("Your changes to listing defaults weren't saved.");
  });

  it("DS3-16: Back with an unsaved change asks first; Keep editing stays with the change, Leave goes; untouched, Back just goes", async () => {
    state.saved = DROPS_ON; // FTUD-85: drops start off, so these edits begin from a saved row with drops on.
    const where = { path: "" };
    const Probe = () => { const l = useLocation(); where.path = l.pathname + l.search; return null; };
    const at = () => render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/declutter/settings"]}><Probe /><DeclutterSettingsPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    const view = at();
    await save();
    fireEvent.click(radio("How much each evening", "20%"));
    expect(await screen.findByText("Not saved yet. Tap Save to keep these.")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Go back" })[0]);
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Leave without saving?");
    expect(sheet).toHaveTextContent("Your changes to listing defaults aren't saved yet.");
    expect(where.path).toBe("/declutter/settings");
    fireEvent.click(within(sheet).getByRole("button", { name: "Keep editing" }));
    // The sheet is gone AND the page under it is back with the edit kept (the page is hidden while the sheet is up).
    await waitFor(() => {
      expect(radio("How much each evening", "20%")).toBeChecked();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(where.path).toBe("/declutter/settings");
    fireEvent.click(screen.getAllByRole("button", { name: "Go back" })[0]);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(where.path).toBe("/declutter?tab=selling"));
    view.unmount();
    at();
    await save();
    fireEvent.click(screen.getAllByRole("button", { name: "Go back" })[0]);
    await waitFor(() => expect(where.path).toBe("/declutter?tab=selling"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saved, or never touched: leaving says nothing", async () => {
    state.saved = DROPS_ON; // FTUD-85: drops start off, so these edits begin from a saved row with drops on.
    const first = open();
    await save();
    first.unmount();
    expect(toast).not.toHaveBeenCalled();
    const view = open();
    const button = await save();
    fireEvent.click(radio("How much each evening", "20%"));
    // The edit shows the unsaved line first, so its absence below is reached, not the first paint.
    expect(await screen.findByText("Not saved yet. Tap Save to keep these.")).toBeInTheDocument();
    fireEvent.click(button);
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("Listing defaults saved."));
    expect(screen.queryByText("Not saved yet. Tap Save to keep these.")).toBeNull();
    view.unmount();
    expect(toast).toHaveBeenCalledTimes(1);
  });
});
