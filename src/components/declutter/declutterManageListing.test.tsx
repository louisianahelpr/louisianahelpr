/**
 * Board 158: the Manage a listing sheet and the paused card. Each row makes the
 * one real call (migration 20261020064354_declutter_manage_listing.sql; its
 * backend proof is ~/.lh-pglite/b3b-manage-listing.mjs, PGlite 3x). "Edit listing" (audit 1028 D1-1, migration
 * 20261029205908, PGlite T11 in src/test/pglite/declutterHandoverChoices.pglite.mjs) shows for a live listing only.
 * @mutate src/components/declutter/DeclutterManageListing.tsx |               {item.status === "live" && (\n              <li>\n                <ListRow variant="flush" onClick={() => setView("edit")} |               {false && (\n              <li>\n                <ListRow variant="flush" onClick={() => setView("edit")}
 * @mutate src/components/declutter/DeclutterManageListing.tsx |               : free ? t("lp.m.lineFree") : dropsOn === null | : dropsOn === null
 * @mutate src/components/declutter/DeclutterManageListing.tsx |         {view === "edit" && <DeclutterEditListing item={item} onDone={close} onDirty={setEditDirty} onBack={() => (editDirty ? setLeaveTo("menu") : setView("menu"))} />} |
 *
 * @mutate src/components/declutter/DeclutterManageListing.tsx |   const deployed = state.data !== "not_deployed"; |   const deployed = true;
 * @mutate src/components/declutter/DeclutterManageListing.tsx | : drops.mutate(on))} | : drops.mutate(!on))}
 * @mutate src/components/declutter/DeclutterManageListing.tsx |       if (relist) await relistListing(item.id); |
 * @mutate src/components/declutter/DeclutterManageListing.tsx |         if (!problem) save.mutate(undefined); |         save.mutate(undefined);
 * @mutate src/components/declutter/DeclutterManageListing.tsx | const raising = priceCents != null && priceCents > item.price_cents && priceCents <= 100_000; | const raising = false;
 * @mutate src/lib/i18n/enListingParts.ts |   "lp.m.pauseBody": "Hide it without losing it. Open offers close.", |   "lp.m.pauseBody": "Hide it without losing it.",
 * OWN-FREE "make it free after __ days" (AutoFreeRow, replacing Q2430's "Free on day 12"; backend proof
 * src/test/pglite/declutterAutoFreeDays.pglite.mjs).
 * @mutate src/components/declutter/AutoFreeRow.tsx | setConfirmDays(d); return; }\n          pick.mutate(d); | setConfirmDays(d); return; }\n          pick.mutate(days);
 * @mutate src/components/declutter/AutoFreeRow.tsx |   if (state.data === "not_deployed") return null; |   if (false) return null;
 * "Keep it up until it sells" (owner 2026-10-29; KeepUpRow; backend proof src/test/pglite/declutterKeepUp.pglite.mjs).
 * @mutate src/components/declutter/KeepUpRow.tsx | onCheckedChange={(v) => flip.mutate(v)} | onCheckedChange={(v) => flip.mutate(!v)}
 * @mutate src/components/declutter/KeepUpRow.tsx |   if (!itemId \|\| state.data === "not_deployed") return null; |   if (!itemId) return null;
 * @mutate src/components/declutter/DeclutterManageListing.tsx |               <KeepUpRow itemId={item.id} rowClassName={ROW} /> |
 * Smart offers (d), owner 2026-10-29 (DeclutterOfferRules; backend proof src/test/pglite/declutterSmartOffers.pglite.mjs).
 * @mutate src/components/declutter/DeclutterOfferRules.tsx | onCheckedChange={(v) => rules.mutate({ accepts: v, auto: v && auto && floorUsable })} | onCheckedChange={(v) => rules.mutate({ accepts: v, auto: auto && floorUsable })}
 * @mutate src/components/declutter/DeclutterOfferRules.tsx |   const on = acceptsOffers !== false; |   const on = true;
 * @mutate src/components/declutter/DeclutterOfferRules.tsx |   const auto = priv.data?.auto_offers === true; |   const auto = false;
 * @mutate src/components/declutter/DeclutterOfferRules.tsx | onClick={() => saveFloor.mutate(suggestion.floorCents)} | onClick={() => saveFloor.mutate(floorCents ?? 0)}
 * Audit 12-1 #38: Manage listing opened from the item page has the same Auto-offer new savers row as from Selling.
 * @mutate src/components/declutter/DeclutterManageListing.tsx | autoOffer={item.status === "live" && item.current_price_cents >= 200 ? <ItemPageAutoLikerOfferRow item={item} /> : undefined} | autoOffer={undefined}
 * F260q (owner 11-11 "Spanish EVERYTHING now"): Manage listing and the seller's panel read enListingParts lp.m.*.
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <SheetHero title={t(view === "edit" ? "lp.m.tEdit" : view === "price" ? "lp.m.tPrice" : view === "sold" ? "lp.m.tSold" : view === "delete" ? "lp.m.tDelete" : "lp.m.tMenu")} /> | <SheetHero title="Manage listing" />
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <ManageGroup title={t("lp.m.gWays")}> | <ManageGroup title="How it gets to buyers">
 * @mutate src/components/declutter/DeclutterManageListing.tsx | : stopped ? t("lp.m.dropsStopped", { price: itemPriceLabel(item.current_price_cents) }) : t("lp.m.dropsOn")} | : stopped ? t("lp.m.dropsStopped", { price: itemPriceLabel(item.current_price_cents) }) : "It drops each evening, never below your lowest price."}
 * @mutate src/components/declutter/DeclutterManageListing.tsx | {t("lp.m.now", { price: itemPriceLabel(item.current_price_cents) })} | Now {itemPriceLabel(item.current_price_cents)}
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <RowText title={t("lp.m.soldElsewhere")}>{t("lp.m.soldBody")}</RowText> | <RowText title="Mark sold elsewhere">Takes it down and keeps it in your history; no fees</RowText>
 * @mutate src/components/declutter/DeclutterManageListing.tsx | {t(paused ? "lp.m.paused" : free ? "lp.m.freeUp" : "lp.m.forSale")} | {paused ? "Paused" : free ? "Your free item is up" : "Your listing is for sale"}
 * @mutate src/components/declutter/DeclutterManageListing.tsx | lead={<>{t("lp.m.fb")} {free ? t("lp.m.fbFree") : t("lp.m.fbPaid")}</>} | lead={<>Post it in your local Facebook groups. {free ? t("lp.m.fbFree") : t("lp.m.fbPaid")}</>}
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const calls: unknown[][] = [];
const manage = { floor_price_cents: 3000, drops_stopped: false };
let deployed = true;
/** Area 06 M9: the listing has no lowest price row yet (declutter manage state answers null). */
let noFloorRow = false;
let autoFree: number | null | "not_deployed" = null;
let keepUp: boolean | "not_deployed" = false;
const offerRules = vi.hoisted(() => ({ auto: false }));
const stateReads = vi.hoisted(() => ({ n: 0 }));
const autoFreeReads = vi.hoisted(() => ({ n: 0 }));
const dropPct = vi.hoisted(() => ({ value: 5 }));

// The porch places reads (D-NEW14; proved in porchPlacesUi.test.tsx): none saved.
vi.mock("@/lib/declutter/strikes", async (orig) => ({ ...(await orig<object>()), fetchMyListingsHidden: async () => false })); // FTUD-172: the seller-hidden notice read
vi.mock("@/lib/declutter/sellerTools", async (orig) => ({ ...(await orig<object>()), fetchSaverFloors: async () => new Map() })); // FTUD-15 (H3): saver floors per item
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
// Declutter trades (20261106163703): the listing's "Open to trades" read is the trade module's; off here.
vi.mock("@/lib/declutter/trades", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/trades")>()),
  fetchAcceptsTrades: async () => false,
}));
vi.mock("@/lib/declutter/api", () => ({
  // Records that the manage-state read RESOLVED, so a test can wait for the data before asserting an absence.
  fetchManageState: async () => { const r = !deployed ? "not_deployed" : noFloorRow ? null : manage; stateReads.n++; return r; },
  setListingPrice: async (...a: unknown[]) => { calls.push(["price", ...a]); return a[1]; },
  setListingDrops: async (...a: unknown[]) => { calls.push(["drops", ...a]); return a[1]; },
  pauseListing: async (...a: unknown[]) => { calls.push(["pause", ...a]); return "paused"; },
  relistListing: async (...a: unknown[]) => { calls.push(["relist", ...a]); return "live"; },
  withdrawItem: async (...a: unknown[]) => { calls.push(["withdraw", ...a]); },
  markSoldElsewhere: async (...a: unknown[]) => { calls.push(["sold_elsewhere", ...a]); },
  // The auto-free read resolves AFTER the manage-state read, as it did on a loaded CI runner (main Vitest
  // run 40816183893, issue #3685): an absence asserted before it resolved saw the row's loading render.
  fetchAutoFreeDays: async () => { await new Promise((r) => setTimeout(r, 30)); const r = autoFree; autoFreeReads.n++; return r; },
  fetchItemDropState: async () => ({ sale_mode: "offers", last_price_drop_on: null, drop_pct: dropPct.value }),
  setAutoFreeDays: async (...a: unknown[]) => { calls.push(["auto_free", ...a]); return a[1]; },
  fetchKeepUp: async () => keepUp,
  setKeepUp: async (...a: unknown[]) => { calls.push(["keep_up", ...a]); return a[1]; },
  fetchMyItemPrivate: async () => ({ floor_price_cents: 3000, pickup_address: "x", pickup_lat: 0, pickup_lng: 0, auto_offers: offerRules.auto }),
  setOfferRules: async (...a: unknown[]) => { calls.push(["offer_rules", ...a]); },
  editListing: async (...a: unknown[]) => { calls.push(["edit", ...a]); return "live"; },
  fetchItemHandovers: async () => ["porch"],
  // Audit 12-1 #38: the item page's sheet reads the seller's auto-offer row (10% on for i1).
  fetchSaverOfferState: async () => ({ saves: null, sends: new Map(), auto: new Map([["i1", 10]]) }),
}));
// The edit form's porch-day chips read the seller's own setting; they have their own test (sellPorchDays.test.tsx).
vi.mock("./SellPorchDays", () => ({ SellPorchDays: () => null }));
vi.mock("@/lib/declutter/aiReply", () => ({
  requestSuggestedFloor: async (...a: unknown[]) => { calls.push(["suggest_floor", ...a]); return { floorCents: 2500, reason: "Similar lamps sold for $25 to $35 near you." }; },
  suggestedReplyErrorMessage: () => "unavailable",
}));

import { enListingParts } from "@/lib/i18n/enListingParts";
import { ManageListingSheet, SellerListingPanel } from "./DeclutterManageListing";
import { buyerPriceLabel } from "./BuyerPrice";

const item = (over: Record<string, unknown> = {}) => ({
  id: "i1", seller_id: "me", status: "live", title: "Mid-century lamp", description: "", category: "home_decor",
  condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 3800, area_label: "Delcambre",
  area_lat: 29.9, area_lng: -91.9, created_at: "2026-10-18T00:00:00Z", porch_ok: true, ...over,
});
function wrap(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}
const sheet = (over: Record<string, unknown> = {}) =>
  wrap(<ManageListingSheet item={item(over) as never} coverUrl={null} open onOpenChange={() => {}} />);
/** FTU-1776 (fix queue 12-03 Q3-43): offers, trades, if-it-doesn't-sell and delivery rows sit under "Selling extras". */
const openExtras = () => fireEvent.click(screen.getByRole("button", { name: /^(Selling extras|Más opciones de venta)/ }));
const sheetAll = (over: Record<string, unknown> = {}) => { const r = sheet(over); openExtras(); return r; };

beforeEach(() => {
  calls.length = 0;
  manage.drops_stopped = false;
  deployed = true;
  noFloorRow = false;
  dropPct.value = 5;
  offerRules.auto = false;
});

describe("Smart offers rows (owner 2026-10-29)", () => {
  it("offers on: Accept offers, Lowest you'll take and Answer offers for me; turning offers off saves auto off too", async () => {
    offerRules.auto = true;
    sheetAll({ accepts_offers: true });
    const accept = await screen.findByRole("switch", { name: "Accept offers" });
    expect(accept.getAttribute("aria-checked")).toBe("true");
    // Area 06 M9 (11-18): a set lowest price shows once, on Change price; no second "Lowest you'll take" row.
    await screen.findByText("Now $38 · lowest $30");
    expect(screen.queryByText("Lowest you'll take")).toBeNull();
    await waitFor(() => expect(screen.getByRole("switch", { name: "Answer offers for me" }).getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(accept);
    await waitFor(() => expect(calls).toContainEqual(["offer_rules", "i1", false, false]));
  });

  it("offers off: no lowest-price or auto row", async () => {
    sheetAll({ accepts_offers: false });
    const accept = await screen.findByRole("switch", { name: "Accept offers" });
    expect(accept.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText("Lowest you'll take")).toBeNull();
    expect(screen.queryByRole("switch", { name: "Answer offers for me" })).toBeNull();
  });

  // Area 06 M9 (11-18): with no lowest price, the drops row says to set one, and "Lowest you'll take" is where to.
  // @mutate src/components/declutter/DeclutterManageListing.tsx | {noFloor ? t("lp.m.dropsNoFloor") : listedOff | {listedOff
  // @mutate src/components/declutter/DeclutterOfferRules.tsx |       {on && floorReady && !floorUsable && ( |       {on && (
  it("no lowest price: drops read 'Set a lowest price first.'", async () => {
    noFloorRow = true;
    sheetAll({ accepts_offers: true });
    expect(await screen.findByText("Set a lowest price first.")).toBeTruthy();
    expect(screen.getByText("Lowest you'll take")).toBeTruthy();
    expect(screen.queryByText(/never below your lowest price/)).toBeNull();
  });

  it("Claude's suggestion is saved only when the seller taps Use", async () => {
    noFloorRow = true;
    sheetAll({ accepts_offers: true });
    fireEvent.click(await screen.findByRole("button", { name: "Suggest one" }));
    expect(await screen.findByText(/Similar lamps sold/)).toBeTruthy();
    expect(calls.some((c) => c[0] === "price")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Use $25" }));
    await waitFor(() => expect(calls).toContainEqual(["price", "i1", 3800, 2500]));
  });
});

describe("Manage a listing (board 158)", () => {
  it("shows only the rows the server can do, with the real price and lowest price", async () => {
    sheet();
    expect(await screen.findByText("Now $38 · lowest $30")).toBeTruthy();
    for (const t of ["Change price or lowest price", "Lower the price each night if it doesn't sell", "Pause listing", "Mark sold elsewhere", "Take down"]) {
      expect(screen.getByText(t)).toBeTruthy();
    }
    expect(screen.getByText("Hide it without losing it. Open offers close.")).toBeTruthy();
  });

  // Walk 3 DS3-18 (12-01): the Share row opens the share sheet or copies the link; it never posts to Facebook itself
  // (the sheet's own "Share to Facebook" button does), so its line promises only the link.
  // @mutate src/lib/i18n/enListingParts.ts | "lp.m.shareBody": "Send the link" | "lp.m.shareBody": "Send the link or post it to Facebook"
  it("DS3-18: the Share row says 'Send the link', with no Facebook promise", async () => {
    sheet();
    await screen.findByText("Now $38 · lowest $30");
    const row = document.querySelector<HTMLElement>("[data-manage-share]")!;
    expect(row).not.toBeNull();
    expect(row.textContent).toBe("ShareSend the link");
    expect(row.textContent).not.toMatch(/Facebook/);
  });

  // Audit 11-10 F336: the rows sit in headed groups, Price / How it gets to buyers / Listing, with Delete last.
  // @mutate src/components/declutter/DeclutterManageListing.tsx |               <ManageGroup title={t("lp.m.gPrice")}>\n | \n
  // @mutate src/components/declutter/DeclutterManageListing.tsx |               <ManageGroup title={t("lp.m.gListing")}>\n | \n
  it("groups the rows under Price and Listing, with Delete the last row", async () => {
    sheet();
    await screen.findByText("Now $38 · lowest $30");
    const price = screen.getByRole("region", { name: "Price" });
    const listing = screen.getByRole("region", { name: "Listing" });
    for (const t of ["Change price or lowest price", "Lower the price each night if it doesn't sell"]) expect(within(price).getByText(t)).toBeTruthy();
    for (const t of ["Pause listing", "Mark sold elsewhere", "Take down"]) expect(within(listing).getByText(t)).toBeTruthy();
    const rows = listing.querySelectorAll("li");
    expect(rows.length).toBeGreaterThan(2);
    expect(rows[rows.length - 1].textContent).toBe("Take downIts photos are deleted. You can list it again with new ones. Pausing keeps them.");
  });

  it("D1-1: a live listing offers Edit listing, which opens the edit form; a paused one does not", async () => {
    const v = sheet();
    fireEvent.click(await screen.findByText("Edit listing"));
    expect(await screen.findByRole("button", { name: "Save changes" })).toBeTruthy();
    expect(screen.getByLabelText("Title")).toHaveValue("Mid-century lamp");
    v.unmount();
    sheet({ status: "paused" });
    await screen.findByText("Put back on sale");
    expect(screen.queryByText("Edit listing")).toBeNull();
    // Audit 11-20 night #3: the sheet says why Edit is missing. FTUD-127: Preview stays for a paused listing.
    expect(screen.getByText("Put it back on sale first to edit it. You can still preview it.")).toBeTruthy();
    expect(document.querySelector('[data-manage-preview]')?.getAttribute("href")).toMatch(/\?preview=buyer$/);
  });

  it("before the migration reaches prod, only taking it down is offered", async () => {
    deployed = false;
    sheet();
    expect(await screen.findByText("Mark sold elsewhere")).toBeTruthy();
    // Wait for the DATA (the manage-state read resolved and React settled), then assert the absence.
    await waitFor(() => expect(stateReads.n).toBeGreaterThan(0));
    await act(async () => {});
    expect(screen.queryByText("Change price or lowest price")).toBeNull();
    expect(screen.queryByText("Lower the price each night if it doesn't sell")).toBeNull();
    expect(screen.queryByText("Pause listing")).toBeNull();
    expect(screen.getByText("Take down")).toBeTruthy();
  });

  // Audit 2 SE2-3 (A2-10): with a day count chosen, the row says it wins over a stopped price; Never says nothing of it.
  // @mutate src/components/declutter/AutoFreeRow.tsx |       {days !== null && <p | {false && <p
  it("make it free after 14 days: says it wins over a stopped price", async () => {
    autoFree = 14;
    const first = sheetAll();
    expect(await screen.findByText("This happens even if you turned price drops off: on day 14 it's free.")).toBeInTheDocument();
    first.unmount();
    autoFree = null;
    sheetAll();
    await screen.findByRole("combobox", { name: "If it doesn't sell, make it free after" });
    expect(screen.queryByText(/even if you turned price drops off/)).toBeNull();
  });

  // LEAD-FREE-AFTER-DROPDOWN (owner 2026-10-31): one row, the label on the left, a native labelled dropdown on the right.
  // @mutate src/components/declutter/AutoFreeRow.tsx |       <div className="flex items-center justify-between gap-3" data-auto-free-row=""> |       <div className="space-y-2" data-auto-free-row="">
  // @mutate src/components/declutter/AutoFreeRow.tsx |         <label htmlFor={id} | <label
  it("make it free after: one row, label left, native dropdown right, explainer under it", async () => {
    autoFree = null;
    sheetAll();
    const pick = await screen.findByRole("combobox", { name: "If it doesn't sell, make it free after" });
    expect(pick.tagName).toBe("SELECT");
    const row = pick.closest("[data-auto-free-row]")!;
    expect(row.className).toMatch(/\bflex\b/);
    expect(row.className).not.toMatch(/\bflex-col\b|\bflex-wrap\b/);
    expect(row.firstElementChild!.tagName).toBe("LABEL");
    expect(row.lastElementChild).toBe(pick.parentElement); // the shared NativeSelect's box (Q2709)
    expect(row.parentElement!.querySelectorAll('[role="radio"]')).toHaveLength(0);
    // V-250 (12-3): under "Never make it free" no line repeats it; a day count gets its explainer under the row.
    expect(row.nextElementSibling).toBeNull();
  });

  it("make it free after 14 days: the explainer sits under the row (V-250)", async () => {
    autoFree = 14;
    sheetAll();
    const pick = await screen.findByRole("combobox", { name: "If it doesn't sell, make it free after" });
    await waitFor(() => expect((pick as HTMLSelectElement).value).toBe("14"));
    expect(pick.closest("[data-auto-free-row]")!.nextElementSibling?.textContent).toMatch(/day 14/);
  });

  it("make it free after __ days: Never by default, each choice sends the seller's choice; hidden before the migration is on prod (OWN-FREE)", async () => {
    autoFree = null;
    const a = sheetAll();
    const pick = await screen.findByRole("combobox", { name: "If it doesn't sell, make it free after" });
    const options = Array.from((pick as HTMLSelectElement).options).map((c) => c.textContent);
    expect(options).toEqual(["Never", "7 days", "14 days", "21 days", "30 days"]);
    expect((pick as HTMLSelectElement).value).toBe("never");
    expect(screen.queryByText("Free on day 12")).toBeNull();
    fireEvent.change(pick, { target: { value: "21" } });
    // FTU-1192: this listing has been up longer than 21 days, so it becomes free tonight: the seller confirms first.
    expect(calls).not.toContainEqual(["auto_free", "i1", 21]);
    fireEvent.click(await screen.findByRole("button", { name: "Make it free tonight" }));
    await waitFor(() => expect(calls).toContainEqual(["auto_free", "i1", 21]));
    a.unmount();
    autoFree = 7;
    calls.length = 0;
    const b = sheetAll();
    await waitFor(() => expect((screen.getByRole("combobox", { name: "If it doesn't sell, make it free after" }) as HTMLSelectElement).value).toBe("7"));
    fireEvent.change(screen.getByRole("combobox", { name: "If it doesn't sell, make it free after" }), { target: { value: "never" } });
    await waitFor(() => expect(calls).toContainEqual(["auto_free", "i1", null]));
    b.unmount();
    autoFree = "not_deployed";
    const readsBefore = autoFreeReads.n;
    sheetAll();
    expect(await screen.findByText("Lower the price each night if it doesn't sell")).toBeTruthy();
    // Wait for the auto-free DATA ("not_deployed" resolved and React settled), then assert the absence.
    await waitFor(() => expect(autoFreeReads.n).toBeGreaterThan(readsBefore));
    await act(async () => {});
    expect(screen.queryByRole("combobox", { name: "If it doesn't sell, make it free after" })).toBeNull();
    autoFree = null;
  });

  // Owner 2026-10-29: "Keep it up until it sells", with its one-line explainer, for a priced or a free listing.
  it("Keep it up until it sells: the switch sends the seller's choice, free listings too; hidden before the migration is on prod", async () => {
    keepUp = false;
    const a = sheetAll();
    const sw = await screen.findByRole("switch", { name: "Keep it up until it sells" });
    expect(screen.getByText(enListingParts["lp.keepUpOff"])).toBeInTheDocument();
    await waitFor(() => expect((sw as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(sw);
    await waitFor(() => expect(calls).toContainEqual(["keep_up", "i1", true]));
    a.unmount();
    const b = sheetAll({ price_cents: 0, current_price_cents: 0 });
    expect(await screen.findByRole("switch", { name: "Keep it up until it sells" })).toBeInTheDocument();
    b.unmount();
    keepUp = "not_deployed";
    sheetAll();
    expect(await screen.findByText("Lower the price each night if it doesn't sell")).toBeTruthy();
    // The keep-up read is cached from the first two sheets; wait for this sheet's own read to answer not_deployed.
    await waitFor(() => {
      expect(screen.getByText("Lower the price each night if it doesn't sell")).toBeTruthy();
      expect(screen.queryByText("Keep it up until it sells")).toBeNull();
    });
    keepUp = false;
  });

  // Audit DC-5: one label, one direction. Manage said "Stop price drops" (on = stopped) while the sell form said
  // "Lower the price each night if it doesn't sell" (on = drops). Now both say the form's words and on = it drops.
  // @mutate src/components/declutter/DeclutterManageListing.tsx |                   checked={!stopped} |                   checked={stopped}
  // @mutate src/components/declutter/DeclutterManageListing.tsx |                 <RowText title={t("lp.dropsSwitch")} id="manage-drops"> |                 <RowText title="Stop price drops" id="manage-drops">
  // @mutate src/components/declutter/SellFormParts.tsx | <span className="block text-ds-15 font-semibold text-foreground">{t("lp.dropsSwitch")}</span> | <span className="block text-ds-15 font-semibold text-foreground">Lower the price?</span>
  it("the drops switch has the sell form's name and on = it drops; off turns them off, on turns them back on (DC-5)", async () => {
    const { DROPS_SWITCH_LABEL } = await import("./sellForm");
    const SellFormParts = await import("./SellFormParts");
    expect(DROPS_SWITCH_LABEL).toBe("Lower the price each night if it doesn't sell");
    // The sell form's own switch reads the same constant (source check: the form needs the whole sell state to render).
    const { readFileSync } = await import("node:fs");
    const { blankComments } = await import("@/test/helpers/blankNonCode");
    const formSrc = blankComments(readFileSync("src/components/declutter/SellFormParts.tsx", "utf8"));
    expect(typeof SellFormParts.SellDropsCard).toBe("function");
    expect(formSrc).toMatch(/<label htmlFor="sell-drops"[\s\S]{0,200}\{t\("lp\.dropsSwitch"\)\}/);
    const a = sheet();
    const sw = await screen.findByRole("switch", { name: DROPS_SWITCH_LABEL });
    await waitFor(() => expect((sw as HTMLButtonElement).disabled).toBe(false));
    expect(sw).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("It drops each evening, never below your lowest price.")).toBeTruthy();
    expect(screen.queryByText("Stop price drops")).toBeNull();
    fireEvent.click(sw);
    await waitFor(() => expect(calls).toContainEqual(["drops", "i1", false]));
    a.unmount();
    calls.length = 0;
    manage.drops_stopped = true;
    sheet();
    const off = await screen.findByRole("switch", { name: DROPS_SWITCH_LABEL });
    await waitFor(() => expect((off as HTMLButtonElement).disabled).toBe(false));
    expect(off).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("It stays at $38.")).toBeTruthy();
    fireEvent.click(off);
    await waitFor(() => expect(calls).toContainEqual(["drops", "i1", true]));
  });

  // Owner 2026-10-28 (money review #3): listed with drops off (drop_pct 0) reads as off, and cannot be "turned back on" here.
  // @mutate src/components/declutter/DeclutterManageListing.tsx |   const stopped = (manage?.drops_stopped ?? false) \|\| listedOff \|\| atFloor; |   const stopped = (manage?.drops_stopped ?? false) \|\| atFloor;
  // DEC-355 (fix queue 1203 Q4-80): it reads off, and turning it on now asks for a lowest price first (src/test/fixQueue1203/q4-80.test.tsx).
  it("a listing put up without price drops shows them off, never claiming they are on", async () => {
    dropPct.value = 0;
    sheet();
    expect(await screen.findByText("Off: you listed it without price drops")).toBeTruthy();
    const sw = screen.getByRole("switch", { name: "Lower the price each night if it doesn't sell" });
    expect(sw).toHaveAttribute("aria-checked", "false");
  });

  it("pause asks first, then calls pause; a paused listing offers Put back on sale instead", async () => {
    sheet();
    fireEvent.click(await screen.findByText("Pause listing"));
    expect(calls).toEqual([]); // DEC-379: it asks first
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    await waitFor(() => expect(calls).toContainEqual(["pause", "i1"]));
    calls.length = 0;
    cleanup();
    sheet({ status: "paused" });
    fireEvent.click(screen.getAllByText("Put back on sale")[0]);
    await waitFor(() => expect(calls).toContainEqual(["relist", "i1"]));
  });

  it("delete and sold-elsewhere ask first, then take it down", async () => {
    sheet();
    fireEvent.click(await screen.findByText("Take down"));
    expect(calls).toEqual([]);
    // Sellinglist-1: Relist is in History, so never "can't be undone"; the photos are said to go.
    expect(screen.getByText("Its photos are removed and open offers close. Nothing is charged. You can relist it from History, but you'll need new photos.")).toBeTruthy();
    expect(screen.queryByText(/can't be undone/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Take down" }));
    await waitFor(() => expect(calls).toContainEqual(["withdraw", "i1"]));
  });

  // A2-5 (audit 2 SE2-1): "Mark sold elsewhere" and "Delete" both called declutter_withdraw_item, so a sale was
  // recorded as a deletion. Mark sold now calls declutter_mark_sold_elsewhere (kept as history); Delete stays a withdraw.
  // @mutate src/components/declutter/DeclutterManageListing.tsx | (view === "sold" ? markSoldElsewhere(item.id) : withdrawItem(item.id)) | withdrawItem(item.id)
  it("Mark sold elsewhere records a sale elsewhere, never a withdraw (A2-5)", async () => {
    sheet();
    fireEvent.click(await screen.findByText("Mark sold elsewhere"));
    expect(screen.getByText(/keep it, photos and all, in your selling history/)).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Mark sold" }));
    await waitFor(() => expect(calls).toEqual([["sold_elsewhere", "i1"]]));
  });

  it("a lowest price above the price is refused before any call", async () => {
    sheet();
    fireEvent.click(await screen.findByText("Change price or lowest price"));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Save price" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.change(screen.getByLabelText("Lowest you'll take"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save price" }));
    await waitFor(() => expect(calls).toContainEqual(["price", "i1", 2500, 2000]));
  });

  // DEC-365: buyers see one fee-included price, so Change price says what that is as the seller types.
  // @mutate src/components/declutter/DeclutterManageListing.tsx | {buyerSees && <p id="manage-price-buyers" | {false && <p id="manage-price-buyers"
  // @mutate src/components/declutter/DeclutterManageListing.tsx | {[item.area_label, ...handoverWays(item, read.data)].filter(Boolean).join(" · ")} | {[item.area_label, ...handoverWays(item, read.data)].filter(Boolean).join(" · ")}<span>{t("dsl.item.buyersPay", { amount: "$1" })}</span>
  it("Change price says what buyers pay, with the service fee, live as it's typed", async () => {
    sheet();
    // Lead 12-12: Manage says it ONCE, under the price box; the menu's summary (FTU-1223) no longer repeats it.
    await screen.findByText("Change price or lowest price");
    expect(screen.queryByText(/^Buyers pay/)).toBeNull();
    fireEvent.click(await screen.findByText("Change price or lowest price"));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "25" } });
    const said = `Buyers pay ${buyerPriceLabel(2500)} with the fee.`;
    expect(buyerPriceLabel(2500)).not.toBe("$25.00");
    expect(screen.getByText(said)).toBeTruthy();
    expect(screen.getAllByText(/^Buyers pay/).map((n) => n.textContent)).toEqual([said]);
    expect(screen.getByLabelText("Price").getAttribute("aria-describedby")).toBe("manage-price-buyers");
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "0" } });
    expect(screen.queryByText(/^Buyers pay/)).toBeNull();
  });

  // NIGHT-SELL-Sellinglist-6: under the lowest was only said on Save, and the seller had to find the other box.
  // @mutate src/components/declutter/DeclutterManageListing.tsx |       {(touched \|\| underFloor) && problem && ( |       {touched && problem && (
  // @mutate src/components/declutter/DeclutterManageListing.tsx | onClick={() => setFloor(price)}> | onClick={() => setFloor(floor)}>
  // @mutate src/components/declutter/DeclutterManageListing.tsx |         ? t("lp.m.pUnder", { price: formatPrice(priceCents), floor: formatPrice(floorC) }) |         ? t("lp.m.pFloor")
  it("a price typed under the lowest is said at once, with a one-tap Also set lowest", async () => {
    sheet();
    fireEvent.click(await screen.findByText("Change price or lowest price"));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "20" } });
    expect(screen.getByRole("alert").textContent).toBe("$20 is under your lowest price, $30.");
    fireEvent.click(screen.getByRole("button", { name: "Also set lowest to $20" }));
    expect((screen.getByLabelText("Lowest you'll take") as HTMLInputElement).value).toBe("20");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /Also set lowest/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save price" }));
    await waitFor(() => expect(calls).toContainEqual(["price", "i1", 2000, 2000]));
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe("Above the listed price (authz/money review 2026-10-20; FTU-0854 fix queue 1203 Q4-65)", () => {
  // FTU-0854: a price listed too low can go up. The server (20261210230000) takes it as the new listed price while
  // no buyer has acted on the listing, so there is still no fake "was" price, and refuses it otherwise.
  it("a price above the one it was listed at says so, is not an error, and is sent to the server", async () => {
    sheet();
    fireEvent.click(await screen.findByText("Change price or lowest price"));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "45" } });
    expect(screen.getByText("This is more than the $40 you listed it at. If no one has made an offer yet, it becomes the new price.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save price" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(calls).toContainEqual(["price", "i1", 4500, 3000]));
  });
});

describe("Paused card (board 158)", () => {
  it("Put back on sale puts it back; at a new price saves the price THEN puts it back", async () => {
    wrap(<SellerListingPanel item={item({ status: "paused" }) as never} coverUrl={null} />);
    expect(screen.getByText("Paused")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put back on sale" }));
    await waitFor(() => expect(calls).toContainEqual(["relist", "i1"]));
    calls.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Put back on sale at a new price" }));
    const price = await screen.findByLabelText("Price");
    await waitFor(() => expect((screen.getByLabelText("Lowest you'll take") as HTMLInputElement).value).toBe("30"));
    fireEvent.change(price, { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "Put back on sale at this price" }));
    await waitFor(() => expect(calls).toEqual([["price", "i1", 3500, 3000], ["relist", "i1"]]));
  });

  // B106 (item page shots 11-01): a giver's free item said "Change the price, stop the drops" (it has neither).
  it("a free item's card names only what a free item can do", () => {
    wrap(<SellerListingPanel item={item({ price_cents: 0, current_price_cents: 0 }) as never} coverUrl={null} />);
    expect(screen.getByText("Your free item is up")).toBeTruthy();
    expect(document.querySelector("[data-seller-panel-line]")?.textContent).toBe("Pause it or take it down.");
    expect(document.body.textContent).not.toMatch(/price|drops|for sale/i);
    expect(document.body.textContent).toMatch(/The link shows its photo and town, and that it's free\./);
  });

  it("audit 12-1 #38: Manage listing from the item page has the Auto-offer new savers row, with the seller's saved %", async () => {
    wrap(<SellerListingPanel item={item() as never} coverUrl={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Manage listing" }));
    openExtras();
    await waitFor(() => expect(document.querySelector('[data-manage-auto-offer] [data-auto-liker-offer="10"]')).not.toBeNull());
    cleanup();
    // A paused listing has no auto offers (Selling gates the row the same way).
    wrap(<SellerListingPanel item={item({ status: "paused" }) as never} coverUrl={null} />);
    expect(document.querySelector("[data-manage-auto-offer]")).toBeNull();
  });

  it("a live listing gets one Manage listing button", () => {
    wrap(<SellerListingPanel item={item() as never} coverUrl={null} />);
    expect(screen.getByRole("button", { name: "Manage listing" })).toBeTruthy();
    expect(screen.queryByText("Paused")).toBeNull();
  });
});

describe("Manage listing in Spanish (F260q)", () => {
  it("the sheet's title, groups, rows and the seller's panel read Spanish; English words are gone", async () => {
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    setLang("es");
    await ensureLangLoaded();
    try {
      sheet();
      expect(await screen.findByText("Administrar anuncio")).toBeTruthy();
      expect(screen.getByText("Vista previa")).toBeTruthy();
      openExtras();
      expect(await screen.findByText("Cómo llega a los compradores")).toBeTruthy();
      expect(screen.getByText("Marcar vendido en otro lado")).toBeTruthy();
      expect(screen.getByText("Se guarda con sus fotos en su historial. No se puede volver a poner a la venta.")).toBeTruthy();
      expect(await screen.findByText(/^Ahora \$38/)).toBeTruthy();
      expect(await screen.findByText("Baja cada tarde, nunca menos de su precio más bajo.")).toBeTruthy();
      const text = document.body.textContent ?? "";
      expect(text).not.toMatch(/Manage listing|How it gets to buyers|Mark sold elsewhere|See your listing|It drops each evening|Change price or lowest/);
      cleanup();
      wrap(<SellerListingPanel item={item() as never} coverUrl={null} />);
      expect(screen.getByText("Su anuncio está a la venta")).toBeTruthy();
      expect(screen.getByText(/^Compártalo en sus grupos locales de Facebook\. El enlace muestra su foto, precio y pueblo\./)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Administrar anuncio" })).toBeTruthy();
    } finally {
      __resetLangForTests();
    }
  });
});

/**
 * DSE-11: "31 listings haven't sold" opened a price box with no item in it, one listing at a time.
 * DSE-14: a paid bump runs on while a listing is paused or down; the pause words said "nothing lost".
 * @mutate src/components/declutter/DeclutterManageListing.tsx | onSaved={() => (queue?.next ? queue.next() : | onSaved={() => (false ? undefined :
 * @mutate src/components/declutter/DeclutterManageListing.tsx |         {view === "price" && (\n          <div className="mb-4 space-y-2" data-price-for={item.id}> |         {false && (\n          <div className="mb-4 space-y-2" data-price-for={item.id}>
 */
describe("the price nudge names its listing and goes on to the next", () => {
  it("DSE-11: the item, where it is in the round, and Save goes to the next one", async () => {
    const next = vi.fn();
    wrap(<ManageListingSheet item={item() as never} coverUrl={null} open startOn="price" suggestDrop queue={{ at: 1, total: 31, next }} onOpenChange={() => {}} />);
    expect(await screen.findByText("Mid-century lamp")).toBeInTheDocument();
    expect(screen.getByText("1 of 31")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Save price" }));
    await waitFor(() => expect(calls.some((c) => c[0] === "price")).toBe(true));
    await waitFor(() => expect(next).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Skip this one" }));
    expect(next).toHaveBeenCalledTimes(2);
  });

  it("DSE-14 / DSE-13: no promise that nothing is lost, and the bump's time is said in the approved words", () => {
    expect(enListingParts["lp.m.pauseBodyKept"]).toBe("Photos, price and settings stay.");
    expect(enListingParts["lp.m.bumpRuns"]).toContain("The time keeps running if the item sells, goes on hold or comes down.");
    expect(enListingParts["lp.m.takeDownBody"]).toBe("Its photos are deleted. You can list it again with new ones. Pausing keeps them.");
  });
});
