/**
 * Fix queue 1203 Q4-80: Declutter Selling tab and seller tools (DeclutterManageListing, away mode, the paused clock).
 * Server behaviour: src/test/pglite/q4-80AwayAndPausedClock.pglite.mjs (18 PASS applied 3x; NEW_MIGRATION=skip RED, 14 FAIL)
 * and src/test/pglite/q4-80SetPriceMakesPrivateRow.pglite.mjs (DEC-361: 16 PASS applied 3x; NEW_MIGRATION=skip RED, 9 FAIL;
 * the review's two-addresses case is RED, 3 FAIL, on the copy-the-newest version).
 *
 * @mutate src/components/declutter/DeclutterManageListing.tsx | onClick={() => setPauseAsk(true)} | onClick={() => pause.mutate(undefined)}
 * @mutate src/components/declutter/DeclutterManageListing.tsx |             {paused && deployed && <PutBackOnSale | {false && deployed && <PutBackOnSale
 * @mutate src/components/declutter/DeclutterManageListing.tsx |           ) : noFloor ? ( |           ) : false ? (
 * @mutate src/components/declutter/ManageListingParts.tsx |     if (floorCents === null \|\| floorCents >= price) { setAskPct(pct); return; } |     if (floorCents === null) { setAskPct(pct); return; }
 * @mutate src/components/declutter/AwayMode.tsx | toast(n === 0 ? t("dt5.away.returnedNone") : n === 1 ? t("dt5.away.returned1") : t("dt5.away.returnedN", { n })) | toast(t("dt5.away.returned"))
 * @mutate supabase/migrations/20261211003000_declutter_away_back_notice_and_paused_clock.sql |     RAISE EXCEPTION 'pickup_windows_required' USING ERRCODE = '22023'; |     NULL;
 * @mutate supabase/migrations/20261211003000_declutter_away_back_notice_and_paused_clock.sql |       AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= now() |       AND i.live_at + interval '14 days' <= now()
 * @mutate supabase/migrations/20261211004000_q4_80_dec361_set_price_makes_private_row.sql |     ON CONFLICT (item_id) DO UPDATE SET floor_price_cents = EXCLUDED.floor_price_cents, updated_at = now(); |     ON CONFLICT (item_id) DO NOTHING;
 * @mutate supabase/migrations/20261211004000_q4_80_dec361_set_price_makes_private_row.sql |     IF v_addresses <> 1 THEN |     IF v_addresses < 1 THEN
 * @mutate src/components/declutter/DeclutterManageListing.tsx | useState(floorCents > 0 ? centsToDollars(floorCents) : "") | useState(centsToDollars(floorCents))
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { newestFunction } from "@/test/helpers/parityReaders";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";

const calls: unknown[][] = [];
const st = vi.hoisted(() => ({ floor: 3000 as number, noFloor: false, dropPct: 5, comeBackN: 2 }));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("@/lib/declutter/trades", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/trades")>()), fetchAcceptsTrades: async () => false }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()), fetchSellerDefaults: async () => null }));
vi.mock("@/lib/declutter/api", () => ({
  fetchManageState: async () => (st.noFloor ? null : { floor_price_cents: st.floor, drops_stopped: false }),
  setListingPrice: async (...a: unknown[]) => { calls.push(["price", ...a]); return a[1]; },
  setListingDrops: async (...a: unknown[]) => { calls.push(["drops", ...a]); return a[1]; },
  setDropPct: async (...a: unknown[]) => { calls.push(["drop_pct", ...a]); return a[1]; },
  pauseListing: async (...a: unknown[]) => { calls.push(["pause", ...a]); return "paused"; },
  relistListing: async (...a: unknown[]) => { calls.push(["relist", ...a]); return "live"; },
  withdrawItem: async () => undefined,
  markSoldElsewhere: async () => undefined,
  fetchAutoFreeDays: async () => null,
  fetchPausedSeconds: async () => 0,
  fetchItemDropState: async () => ({ sale_mode: "offers", last_price_drop_on: null, drop_pct: st.dropPct }),
  setAutoFreeDays: async () => null,
  fetchKeepUp: async () => false,
  setKeepUp: async () => false,
  fetchMyItemPrivate: async () => null,
  setOfferRules: async () => undefined,
  editListing: async () => "live",
  fetchItemHandovers: async () => ["porch"],
  fetchSaverOfferState: async () => ({ saves: null, sends: new Map(), auto: new Map() }),
  fetchMyAway: async () => ({ back_on: "2026-12-20" }),
  fetchMyCart: async () => [],
  fetchSellerAwayUntil: async () => null,
}));
vi.mock("@/lib/declutter/sellerTools", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerTools")>()),
  comeBack: async () => st.comeBackN,
}));
vi.mock("@/components/declutter/SellPorchDays", () => ({ SellPorchDays: () => null }));

import { ManageListingSheet } from "@/components/declutter/DeclutterManageListing";
import { AwayCard } from "@/components/declutter/AwayMode";
import { onSaleSince } from "@/components/declutter/ManageListingParts";

const item = (over: Record<string, unknown> = {}) => ({
  id: "i1", seller_id: "me", status: "live", title: "Mid-century lamp", description: "", category: "home_decor",
  condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 3800, area_label: "Delcambre",
  area_lat: 29.9, area_lng: -91.9, created_at: "2026-10-18T00:00:00Z", porch_ok: true, ...over,
});
const wrap = (node: React.ReactNode) =>
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider></MemoryRouter>);
const sheet = (over: Record<string, unknown> = {}, startOn: "menu" | "price" = "menu") =>
  wrap(<ManageListingSheet item={item(over) as never} coverUrl={null} open startOn={startOn} onOpenChange={() => {}} />);
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");

beforeEach(() => {
  calls.length = 0;
  st.floor = 3000;
  st.noFloor = false;
  st.dropPct = 5;
  st.comeBackN = 2;
  vi.mocked(toast).mockClear();
  cleanup();
});

describe("Q4-80 Manage listing", () => {
  it("DEC-379 FTU-1194: Pause asks first, in the bulk bar's words, and only Pause in the sheet pauses", async () => {
    sheet();
    fireEvent.click(await screen.findByText("Pause listing"));
    expect(await screen.findByText("Pause this listing?")).toBeTruthy();
    expect(screen.getByText("It comes off Browse until you put it back on sale. Open offers on it close and the buyers are told.")).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(calls).toEqual([["pause", "i1"]]));
  });

  it("DEC-364: a paused listing's Put back on sale is the first action, under the summary, and not buried in Listing", async () => {
    const v = sheet({ status: "paused" });
    const btn = await screen.findByRole("button", { name: "Put back on sale" });
    expect(btn.closest("[data-manage-put-back]")).not.toBeNull();
    expect(screen.getByText("Back on sale with its photos and price.")).toBeTruthy();
    // Before every group of settings, and nothing in the Listing group puts it back or pauses it.
    const firstGroup = v.container.ownerDocument.querySelector("[data-manage-group]");
    expect(firstGroup).not.toBeNull();
    expect(btn.compareDocumentPosition(firstGroup!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText("Put back on sale")).toHaveLength(1);
    expect(screen.queryByText("Pause listing")).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(calls).toEqual([["relist", "i1"]]));
  });

  it("DEC-361: Change price on a listing with no lowest-price row opens the editor with an empty lowest price, and saving sets one", async () => {
    st.noFloor = true;
    const v = sheet({}, "price");
    expect(await screen.findByText("Set a lowest price to change this listing's price.")).toBeTruthy();
    expect(v.container.ownerDocument.querySelector('[data-manage-listing] .animate-pulse')).toBeNull();
    const floor = screen.getByLabelText("Lowest you'll take") as HTMLInputElement;
    expect(floor.value).toBe("");
    expect((screen.getByLabelText("Price") as HTMLInputElement).value).toBe("38");
    // Saving with no lowest price says what is missing and sends nothing.
    fireEvent.click(screen.getByRole("button", { name: "Save price" }));
    expect(await screen.findByText("Your lowest price must be at least $1 and no more than your price.")).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.change(floor, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save price" }));
    await waitFor(() => expect(calls).toEqual([["price", "i1", 3800, 2000]]));
  });

  it("DEC-355: a listing posted with drops off can turn them on: it asks for a lowest price under the price, then sets the step", async () => {
    st.dropPct = 0;
    st.floor = 3800; // posting with drops off saves lowest = price
    sheet();
    const ten = await screen.findByRole("radio", { name: "10%" });
    expect(screen.getByRole("radio", { name: "Off" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(ten);
    const floor = await screen.findByLabelText(/Price drops need a lowest price under \$38/);
    expect((floor as HTMLInputElement).value).toBe("19"); // the default 50% of the price
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save and turn on" }));
    await waitFor(() => expect(calls).toEqual([["price", "i1", 3800, 1900], ["drop_pct", "i1", 10], ["drops", "i1", true]]));
  });

  it("DEC-355: with a lowest price under the price, picking a percent changes the step at once; the switch is no longer locked", async () => {
    sheet();
    fireEvent.click(await screen.findByRole("radio", { name: "15%" }));
    await waitFor(() => expect(calls).toEqual([["drop_pct", "i1", 15], ["drops", "i1", true]]));
    expect(screen.queryByText(/Price drops need a lowest price/)).toBeNull();
    cleanup();
    st.dropPct = 0;
    sheet();
    const sw = await screen.findByRole("switch", { name: "Lower the price each night if it doesn't sell" });
    await screen.findByText("Off: you listed it without price drops");
    expect((sw as HTMLButtonElement).disabled).toBe(false);
  });

  it("DEC-360: a paused listing is put back on sale everywhere; Relist is left for the taken-down one (new photos)", () => {
    expect(enListingParts["lp.m.relist"]).toBe("Put back on sale");
    expect(enListingParts["lp.m.tBack"]).toBe("Back on sale.");
    expect(enListingParts["lp.m.relistNew"]).toBe("Put back on sale at a new price");
    expect(enListingParts["lp.m.pausedEdit"]).toBe("Put it back on sale first to edit or preview it.");
    expect(enDeclTop5["dt5.home.relist1"]).toBe("1 paused listing: put it back on sale");
    expect(enDeclTop5["dt5.home.relistN"]).toBe("{n} paused listings: put them back on sale");
    for (const k of ["lp.m.relist", "lp.m.relistNew", "lp.m.relistAt", "lp.m.relisting", "lp.m.pausedEdit", "lp.m.relistNote"] as const) {
      expect(enListingParts[k], k).not.toMatch(/relist/i);
      expect(esListingParts[k], k).not.toMatch(/publicar/i);
    }
    expect(esDeclTop5["dt5.home.relist1"]).not.toMatch(/publicar/i);
  });
});

describe("Q4-80 away mode and the paused clock", () => {
  it("DEC-348: I'm back says what really came back (0, 1 or n), in English and Spanish", async () => {
    for (const [n, words] of [[0, "Away mode is off. No listings needed to go back up."], [1, "Welcome back. 1 listing is for sale again."], [3, "Welcome back. 3 listings are for sale again."]] as const) {
      cleanup();
      vi.mocked(toast).mockClear();
      st.comeBackN = n;
      wrap(<AwayCard userId="me" />);
      fireEvent.click(await screen.findByRole("button", { name: "I'm back" }));
      await waitFor(() => expect(toast).toHaveBeenCalledWith(words));
    }
    expect(Object.keys(esDeclTop5)).toEqual(expect.arrayContaining(["dt5.away.returnedNone", "dt5.away.returned1", "dt5.away.returnedN"]));
  });

  it("DEC-348: the newest definitions: I'm back refuses and keeps away mode; the cron return tells the seller", () => {
    const back = newestFunction("declutter_come_back");
    expect(back.file).toContain("20261211003000");
    const b = flat(back.body);
    const refuse = b.indexOf("RAISE EXCEPTION 'pickup_windows_required'");
    expect(refuse).toBeGreaterThan(0);
    expect(b.indexOf("RAISE EXCEPTION 'away_seller_out'")).toBeGreaterThan(refuse);
    expect(b.indexOf("RETURN public.declutter_away_return(v_uid)")).toBeGreaterThan(refuse);
    const ret = flat(newestFunction("declutter_away_return").body);
    expect(ret).toContain("'You''re back'");
    expect(ret).toContain("'/declutter/settings'");
    expect(ret.indexOf("declutter_notify")).toBeLessThan(ret.indexOf("DELETE FROM public.declutter_seller_away"));
  });

  it("DEC-350: paused time is kept apart (paused_seconds) and only auto-free, the nudge and price_drops leave it out; live_at is never moved", () => {
    const clock = flat(newestFunction("declutter_items_paused_clock").body);
    expect(clock).toContain("NEW.paused_at := now();");
    expect(clock).toContain("NEW.paused_seconds := COALESCE(OLD.paused_seconds, 0) + greatest(0, floor(extract(epoch FROM now() - OLD.paused_at)))::integer;");
    // live_at keeps meaning "when it was listed" (saved-search new matches, Browse newest, owner counts).
    expect(clock).not.toMatch(/NEW\.live_at\s*:=/);
    expect(clock).not.toMatch(/security definer/i);
    const due = newestFunction("declutter_auto_free_due");
    expect(due.file).toContain("20261211003000");
    expect(flat(due.body)).toContain("COALESCE(i.live_at, i.submitted_at, i.created_at) + make_interval(secs => i.paused_seconds) + make_interval(days => p.auto_free_days) <= now()");
    expect(flat(newestFunction("declutter_price_nudge_sweep").body)).toContain("AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= now()");
    const home = flat(newestFunction("declutter_selling_home").body);
    expect(home.split("i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= v_now").length - 1).toBe(2);
    expect(home).not.toMatch(/i\.live_at \+ interval '14 days'/);
  });

  it("DEC-355: the Spanish drop words match the rest of the Spanish copy (cada tarde, Apagado)", () => {
    expect(esListingParts["lp.m.tDropPct"]).toBe("Ahora baja {pct}% cada tarde.");
    expect(esListingParts["lp.m.dropOff"]).toBe("Apagado");
  });

  it("DEC-350: the Manage sheet's free-after age leaves paused time out too", () => {
    expect(onSaleSince("2026-12-01T00:00:00.000Z", 3 * 86_400)).toBe("2026-12-04T00:00:00.000Z");
    expect(onSaleSince(null, 100)).toBeNull();
  });

  it("DEC-361: the newest declutter_set_listing_price makes the missing private row, from the seller's own address for that spot", () => {
    const fn = newestFunction("declutter_set_listing_price");
    expect(fn.file).toContain("20261211004000");
    const b = flat(fn.body);
    expect(b).toContain("ON CONFLICT (item_id) DO UPDATE SET floor_price_cents = EXCLUDED.floor_price_cents");
    expect(b).toContain("WHERE p.seller_id = v_uid");
    expect(b).toContain("RAISE EXCEPTION 'listing_no_pickup_spot'");
    expect(b).not.toMatch(/IF NOT FOUND THEN RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404'; END IF; -- Prod CHECK/);
  });

  it("DEC-361: the address is copied only when every listing at that spot has the same one; two different ones say so", () => {
    const b = flat(newestFunction("declutter_set_listing_price").body);
    expect(b).toContain("SELECT count(DISTINCT lower(btrim(p.pickup_address))) INTO v_addresses");
    expect(b).toMatch(/IF v_addresses <> 1 THEN RAISE EXCEPTION 'listing_no_pickup_spot'/);
    expect(b.indexOf("IF v_addresses <> 1")).toBeLessThan(b.indexOf("INSERT INTO public.declutter_item_private"));
  });
});
