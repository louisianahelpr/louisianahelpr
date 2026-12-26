/**
 * Bump, both sides of it (audit 12-25, money.json).
 *   MON-04: back from paying for a bump, the seller landed on Selling with no word that the payment worked.
 *   MON-03: a paid bump sorts first in every order, and no card or item page said it was paid for.
 *
 * @mutate src/components/declutter/DeclutterMineViews.tsx |   useBumpReturn(); // MON-04: back from paying for a bump\n |
 * @mutate src/components/declutter/useBumpReturn.ts |     setParams((p) => { const next = new URLSearchParams(p); next.delete("bumped"); return next; }, { replace: true }); |
 * @mutate src/components/declutter/useBumpReturn.ts |     reread();\n |
 * @mutate src/components/declutter/DeclutterItemCard.tsx |       {isBumped(item) && item.status !== "reserved" && | {false &&
 * @mutate src/components/declutter/DemandLine.tsx |   const ad = isBumped({ bumped_until: bump.data?.get(itemId) ?? null }); |   const ad = false;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { DeclutterItem } from "@/lib/declutter/api";
import "@/lib/i18n/enItemPage";
import { ensureLangLoaded, setLang, __resetLangForTests } from "@/lib/i18n/language";
import { blankComments } from "./helpers/blankNonCode";

const said = vi.hoisted(() => [] as string[]);
const bump = vi.hoisted(() => ({ until: null as string | null }));
vi.mock("sonner", () => ({ toast: Object.assign((m: string) => { said.push(m); }, { success: () => {}, error: () => {}, dismiss: () => {} }) }));
vi.mock("@/lib/declutter/demand", async (orig) => ({ ...(await orig<object>()), fetchItemDemand: async () => null }));
vi.mock("@/lib/declutter/bump", async (orig) => ({
  ...(await orig<object>()),
  fetchBumpedUntil: async ({ itemId }: { itemId?: string } = {}) => new Map(bump.until && itemId ? [[itemId, bump.until]] : []),
}));

import { useBumpReturn } from "@/components/declutter/useBumpReturn";
import { ItemCard } from "@/components/declutter/DeclutterItemCard";
import { DemandLine } from "@/components/declutter/DemandLine";

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const item = (over: Partial<DeclutterItem> = {}): DeclutterItem => ({
  id: "i1", seller_id: "s1", status: "live", title: "Oak chair", description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
  price_cents: 4000, current_price_cents: 4000, area_label: "Lafayette", area_lat: 30.2, area_lng: -92, created_at: hours(-50), live_at: hours(-50),
  porch_ok: true, accepts_offers: true, handovers: ["porch"], ...over,
}) as DeclutterItem;

beforeEach(() => { said.length = 0; bump.until = null; });
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("MON-04: back from paying for a bump", () => {
  function Selling() {
    useBumpReturn();
    return <p data-testid="url">{useLocation().search}</p>;
  }
  const open = (url: string, qc = new QueryClient()) => {
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><Selling /></MemoryRouter></QueryClientProvider>);
    return qc;
  };

  it("says the payment went through, once, reads the bump again and drops the flag", async () => {
    const qc = new QueryClient();
    const again = vi.spyOn(qc, "invalidateQueries");
    open("/declutter?tab=selling&bumped=1", qc);
    await waitFor(() => expect(said).toEqual(["Paid. Your listing moves to the top in a minute or so."]));
    await waitFor(() => expect(screen.getByTestId("url").textContent).toBe("?tab=selling"));
    expect(again).toHaveBeenCalledWith({ queryKey: ["declutter", "bumped"] });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(said).toHaveLength(1);
  });

  it("in Spanish too, and nothing on an ordinary visit", async () => {
    open("/declutter?tab=selling");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(said).toEqual([]);
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    open("/declutter?tab=selling&bumped=1");
    await waitFor(() => expect(said).toEqual(["Pagado. Su artículo sube al primer lugar en un minuto, más o menos."]));
  });

  it("is what Selling runs, and the flag is the one the payment page sends back", () => {
    expect(blankComments(readFileSync("src/components/declutter/DeclutterMineViews.tsx", "utf8"))).toMatch(/\buseBumpReturn\(\);/);
    expect(readFileSync("supabase/functions/declutter-checkout/index.ts", "utf8").match(/\/declutter\?view=selling&bumped=1/g)?.length).toBeGreaterThan(1);
  });
});

describe("MON-03: a paid placement says it is an ad", () => {
  const card = (i: DeclutterItem) => {
    render(<MemoryRouter><ItemCard item={i} miles={null} approximate={false} /></MemoryRouter>);
    const ad = document.querySelector("[data-card-ad]")?.textContent ?? null;
    cleanup();
    return ad;
  };
  it("on the card, only while the bump runs and only where it sorts first", () => {
    expect(card(item({ bumped_until: hours(5) }))).toBe("Ad");
    expect(card(item({ bumped_until: hours(-1) }))).toBeNull();
    expect(card(item({}))).toBeNull();
    // An item on hold does not sort first (browseFilters bumpedFirst), so it is not an ad there.
    expect(card(item({ bumped_until: hours(5), status: "reserved" }))).toBeNull();
  });
  it("on the item page", async () => {
    const page = () => render(<QueryClientProvider client={new QueryClient()}><DemandLine itemId="i1" /></QueryClientProvider>);
    bump.until = hours(5);
    page();
    expect((await screen.findByText(/^Ad\./)).textContent).toBe("Ad. The seller paid to show this item first.");
    cleanup();
    bump.until = null;
    page();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(document.querySelector("[data-item-ad]")).toBeNull();
  });
});
