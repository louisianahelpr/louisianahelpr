/**
 * Fix queue 12-03, Q4-43 (Declutter: Browse, search, filters, map and saved searches).
 * SQL proof: src/test/pglite/declutterSavedSearchBuyerPriceTradesWays.pglite.mjs (DEC-006, DEC-009, DEC-458).
 * /search proofs (DEC-011, FTU-0212, FTU-0043, FTU-0157, DEC-007's row): ./q4-43-search.test.tsx.
 *
 * @mutate src/lib/declutter/browseFilters.ts |   return priceCents === 0 ? 0 : buyNowTotalCents(priceCents); |   return priceCents;
 * @mutate src/components/declutter/DeclutterItemCard.tsx |   if (item.status === "reserved") return "reserved"; |   if (false) return "reserved";
 * @mutate src/lib/declutter/browseFilters.ts |   return rows.filter((r) => r.item.status !== "reserved").length; |   return rows.length;
 * @mutate src/lib/declutter/browseFilters.ts |   return bumpedFirst(heldLast(byWordRank(kept, query)), now); |   return bumpedFirst(heldLast(kept), now);
 * @mutate src/lib/savedSearches.ts |     if (e.tradesOnly) p.set("trades", "1"); |     void 0;
 * @mutate src/lib/savedSearches.ts |     && a.tradesOnly === b.tradesOnly && a.ways.join(",") === b.ways.join(","); |     ;
 * @mutate src/lib/savedSearches.ts | p.set("near", `${s.origin_lat},${s.origin_lng}`); | void 0;
 * @mutate src/components/declutter/DeclutterMilesFrom.tsx |   const lost = !saved && maxMiles !== null && origin.status === "none"; |   const lost = false;
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ItemCard, photoTagOf } from "@/components/declutter/DeclutterItemCard";
import { DeclutterSavedNear } from "@/components/declutter/DeclutterMilesFrom";
import type { OriginAsk } from "@/components/declutter/DeclutterBrowseBar";
import { NO_FILTERS, applyBrowseFilters, forSaleCount, savedNearFromParams, shownPriceCents } from "@/lib/declutter/browseFilters";
import { buyerPriceLabel } from "@/components/declutter/BuyerPrice";
import { filterWords, hasExtras, resultsPath, sameSearch, type SavedSearch, type SearchDraft } from "@/lib/savedSearches";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const base = { seller_id: "u2", status: "live", category: "furniture", condition_stars: 4, delivery_size: "small", area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, porch_ok: true, accepts_trades: false, created_at: "2026-12-01T00:00:00Z", live_at: "2026-12-01T00:00:00Z", description: null as string | null };
const item = (id: string, title: string, cents: number, extra: Record<string, unknown> = {}) => ({ ...base, id, title, price_cents: cents, current_price_cents: cents, ...extra });
const rowsOf = (items: ReturnType<typeof item>[]) => items.map((i, n) => ({ item: i, miles: n }));
const run = (items: ReturnType<typeof item>[], query: string, f: Partial<typeof NO_FILTERS> = {}) =>
  applyBrowseFilters(rowsOf(items) as never, { ...NO_FILTERS, ...f }, query, new Map(), new Date("2026-12-04T12:00:00Z")) as { item: ReturnType<typeof item> }[];
const dollars = (label: string) => Number(label.replace(/[^0-9.]/g, ""));
const defs = () => effectiveDefs(join(process.cwd(), "supabase", "migrations"));
const fnBody = (all: ReturnType<typeof defs>, name: string) => blankSqlComments(all.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("Q4-43", () => {
  it("DEC-006 FTU-0707 FTU-1054: the price filter keeps only cards whose shown price is inside it", () => {
    const items = [item("a", "Lamp twenty", 2000), item("b", "Lamp eighteen fifty", 1850), item("c", "Lamp eighteen", 1800), item("d", "Free lamp", 0)];
    const kept = run(items, "", { maxDollars: 20 });
    expect(kept.map((r) => r.item.id).sort()).toEqual(["c", "d"]);
    expect(kept.length).toBeGreaterThan(1);
    for (const r of kept) expect(dollars(buyerPriceLabel(r.item.current_price_cents)) || 0).toBeLessThanOrEqual(20);
    expect(shownPriceCents(0)).toBe(0);
    expect(shownPriceCents(2000)).toBe(2170);
    // "$21 and up" keeps the $20.00 item, whose card shows $21.70.
    expect(run(items, "", { minDollars: 21 }).map((r) => r.item.id)).toEqual(["a"]);
    const all = defs();
    expect(all.size).toBeGreaterThan(500);
    for (const fn of ["saved_search_new_counts", "deliver_saved_search_item_alerts", "declutter_dropped_into_budget"]) {
      expect(fnBody(all, fn), fn).toContain("declutter_buyer_total_cents(");
    }
  });

  it("DEC-007: an item on hold says so on its card, sorts after the ones for sale and is not counted", () => {
    expect(photoTagOf({ accepts_trades: true, status: "reserved" }, "new", false)).toBe("reserved");
    expect(photoTagOf({ accepts_trades: true, status: "reserved" }, null, true)).toBe("mine");
    const r = render(<MemoryRouter><ItemCard item={item("h", "Oak rocking chair", 4000, { status: "reserved" }) as never} miles={2} approximate={false} /></MemoryRouter>);
    const tag = r.container.querySelector("[data-card-reserved]");
    expect(tag?.textContent).toBe("On hold");
    r.unmount();
    const live = render(<MemoryRouter><ItemCard item={item("l", "Oak rocking chair", 4000) as never} miles={2} approximate={false} /></MemoryRouter>);
    expect(live.container.querySelector("[data-card-reserved]")).toBeNull();
    live.unmount();
    const kept = run([item("h", "Held chair", 1000, { status: "reserved" }), item("l", "Live chair", 1000)], "");
    expect(kept.map((x) => x.item.id)).toEqual(["l", "h"]);
    expect(forSaleCount(kept)).toBe(1);
  });

  it("DEC-009: a saved search keeps Open to trades and How you get it, says them, opens with them and is a different search", () => {
    const row = { id: "s1", name: "x", section: "declutter", query: "crib", category: null, min_budget: null, max_budget: null, radius_miles: null, parish: null, location_keyword: null, notify_enabled: true, notify_email: false, last_seen_at: null, created_at: "2026-12-01T00:00:00Z", trades_only: true, ways: ["meetup"] } as SavedSearch;
    const path = new URL(resultsPath(row), "https://x.test");
    expect(path.searchParams.get("trades")).toBe("1");
    expect(path.searchParams.get("ways")).toBe("meetup");
    expect(filterWords(row)).toEqual(expect.arrayContaining(["open to trades", "meet at a safe spot"]));
    const draft: SearchDraft = { section: "declutter", query: "crib", category: null, minDollars: null, maxDollars: null, radiusMiles: null, extras: { freeOnly: false, porchOnly: false, dropsOnly: false, conditions: [] } };
    expect(sameSearch(row, draft)).toBe(false);
    expect(sameSearch(row, { ...draft, extras: { ...draft.extras!, tradesOnly: true, ways: ["meetup"] } })).toBe(true);
    // With only Trades OK or a way picked, there is something to save.
    expect(hasExtras({ ...draft.extras!, tradesOnly: true })).toBe(true);
    expect(hasExtras({ ...draft.extras!, ways: ["delivery"] })).toBe(true);
    const all = defs();
    expect(fnBody(all, "deliver_saved_search_item_alerts")).toContain("s.trades_only");
    expect(fnBody(all, "saved_search_new_counts")).toContain("s.ways");
  });

  it("DEC-010: a saved search opens Browse measuring from where it was saved, and a dropped distance says why", () => {
    const row = { id: "s1", name: "x", section: "declutter", query: "", category: null, min_budget: null, max_budget: null, radius_miles: 10, parish: null, location_keyword: null, notify_enabled: true, notify_email: false, last_seen_at: null, created_at: "2026-12-01T00:00:00Z", origin_lat: 30.45, origin_lng: -91.15 } as SavedSearch;
    const p = new URL(resultsPath(row), "https://x.test").searchParams;
    expect(p.get("near")).toBe("30.45,-91.15");
    expect(savedNearFromParams(p)).toEqual({ lat: 30.45, lng: -91.15 });
    expect(savedNearFromParams(new URLSearchParams("near=abc"))).toBeNull();
    expect(new URL(resultsPath({ ...row, radius_miles: null }), "https://x.test").searchParams.get("near")).toBeNull();
    const ask = (over: Partial<OriginAsk>): OriginAsk => ({ origin: { status: "ready", lat: 30.45, lng: -91.15, source: "profile", approximate: true }, asked: false, asking: false, canAskAgain: false, deviceNote: null, askDevice: vi.fn(), ...over });
    const saved = ask({ fromSavedSearch: true });
    const r = render(<DeclutterSavedNear ask={saved} maxMiles={10} />);
    expect(screen.getByText("Miles from where you saved this search")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use my location" }));
    expect(saved.askDevice).toHaveBeenCalledTimes(1);
    r.unmount();
    const none = render(<DeclutterSavedNear ask={ask({ origin: { status: "none", zipOnFile: false } })} maxMiles={10} />);
    expect(screen.getByText("Add your ZIP in your profile or use your location to see items within 10 mi.")).toBeInTheDocument();
    none.unmount();
    const quiet = render(<DeclutterSavedNear ask={ask({})} maxMiles={10} />);
    expect(quiet.container.textContent).toBe("");
  });

  it("DEC-019: Browse search puts whole-word title matches ahead of part-of-a-word ones", () => {
    const kept = run([item("t", "Tablet holder", 1000), item("s", "Adjustable roller skates", 1000, { description: "table of sizes inside" }), item("c", "Coffee table", 1000)], "table");
    expect(kept.length).toBeGreaterThan(1);
    expect(kept[0].item.id).toBe("c");
    // Price sorts stay as they are.
    const byPrice = run([item("c", "Coffee table", 3000), item("t", "Tablet holder", 1000)], "table", { sort: "price_low" });
    expect(byPrice.map((x) => x.item.id)).toEqual(["t", "c"]);
  });

  it("DEC-458: the Wanted matches App switch alone no longer stops the saved-search bell and email", () => {
    const fn = fnBody(defs(), "deliver_saved_search_item_alerts");
    expect(fn.length).toBeGreaterThan(2000);
    expect(fn).not.toContain("np.declutter_wanted");
    expect(fn).toContain("'type', 'declutter_wanted'");
    // The push and email gates stay in their senders. (Read from the newest restatement, Q1-17 DEC-002, then Q4-79 DEC-307.)
    const mig = readFileSync(join(process.cwd(), "supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql"), "utf8");
    expect(mig).toContain("DEC-458");
  });
});
