/**
 * Q5-04 (fix queue 1203): Declutter browse, saved searches. DEC-040, FTU-0054, DEC-034, FTU-0214.
 * @mutate src/components/landing/FreshDeclutterStrip.tsx | title={displayTitle(it.title)}>{displayTitle(it.title)}</span> | title={it.title}>{it.title}</span>
 * @mutate src/components/savedSearches/SaveSearchButton.tsx | const isSaved = alreadySaved \|\| | const isSaved = false \|\|
 * @mutate src/components/declutter/declutterMineItems.ts | { key: "saved_searches", label, to: SAVED_SEARCHES_PATH } | { key: "x", label, to: SAVED_SEARCHES_PATH }
 * @mutate src/components/landing/FreshDeclutterStrip.tsx | es?.["landing.porchPickup"] ?? "Porch pickup" | "Porch pickup"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock("@/lib/routePrefetch", async (orig) => ({ ...(await orig<object>()), whenPageSettled: (fn: () => void) => { fn(); return () => {}; } }));
vi.mock("@/lib/savedSearches", async (orig) => ({ ...(await orig<object>()), fetchSavedSearches: async () => h.rows }));

import FreshDeclutterStrip, { FreshDeclutterFailed } from "@/components/landing/FreshDeclutterStrip";
import { SaveSearchButton } from "@/components/savedSearches/SaveSearchButton";
import { declutterMineItems, withSavedSearchesRow } from "@/components/declutter/declutterMineItems";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import type { FreshItem } from "@/components/landing/FreshDeclutterSection";

const src = (p: string) => readFileSync(p, "utf8");
const item = (o: Partial<FreshItem>): FreshItem => ({ id: "i1", title: "vera bradley bag", category: "other", condition_stars: 4, porch_ok: true, price_cents: 2000, current_price_cents: 2000, area_label: "Lafayette", photo: null, photoFull: null, ...o });
const strip = (items: FreshItem[]) => render(<MemoryRouter><FreshDeclutterStrip items={items} /></MemoryRouter>);

beforeEach(() => { cleanup(); window.localStorage.clear(); h.rows = []; });

describe("DEC-040: landing cards use the same smart title case as Browse", () => {
  it("DEC-040: a lowercase title reads Vera Bradley Bag on the landing card, text and title attribute", () => {
    strip([item({}), item({ id: "i2", porch_ok: false })]);
    const el = document.querySelectorAll("[data-card-title]")[0] as HTMLElement;
    expect(el.textContent).toBe("Vera Bradley Bag");
    expect(el.getAttribute("title")).toBe("Vera Bradley Bag");
  });
});

describe("FTU-0054: the Declutter strip and the landing's loose English speak Spanish", () => {
  it("FTU-0054: every new key has Spanish that differs from the English", () => {
    for (const k of ["landing.declutterFailed", "landing.porchPickup", "landing.free", "landing.priceDropped", "landing.appleFailed"] as const) {
      expect(enLanding[k]).toBeTruthy();
      expect(esLanding[k]).toBeTruthy();
      expect(esLanding[k]).not.toBe(enLanding[k]);
    }
    expect(esLanding["landing.free"]).toBe("Gratis");
  });
  it("FTU-0054: Spanish saved: the porch tag, Free and the price-drop words are Spanish; the failed line too", async () => {
    window.localStorage.setItem("helpr_lang", "es");
    strip([item({}), item({ id: "i2", porch_ok: false, current_price_cents: 0, price_cents: 0 }), item({ id: "i3", current_price_cents: 1500, price_cents: 2000 })]);
    await waitFor(() => expect(document.body.textContent).toContain("Gratis"), { timeout: 8000 });
    const text = document.body.textContent ?? "";
    expect(text).toContain(esLanding["landing.porchPickup"]);
    expect(text).toContain(esLanding["landing.priceDropped"]);
    expect(text).not.toMatch(/Porch pickup|Price dropped/);
    cleanup();
    render(<MemoryRouter><FreshDeclutterFailed /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("landing-fresh-declutter-failed").textContent).toBe(esLanding["landing.declutterFailed"]), { timeout: 8000 });
  });
  it("FTU-0054: English stays English", () => {
    strip([item({}), item({ id: "i2", porch_ok: false, current_price_cents: 0, price_cents: 0 })]);
    expect(document.body.textContent).toContain("Porch pickup");
    expect(document.body.textContent).toContain("Free");
  });
  it("FTU-0054: the Apple toast, the hero form name and the job eyebrow read the Spanish words", () => {
    const apple = src("src/components/landing/LandingAppleButton.tsx");
    expect(apple.length).toBeGreaterThan(1500);
    expect(apple).toContain('es?.["landing.appleFailed"]');
    expect(apple).not.toMatch(/toast\.error\("Apple/);
    expect(src("src/components/landing/HeroSection.tsx")).toContain('aria-label={es ? es.searchLabel : "Search Helpr"}');
    expect(src("src/components/landing/LiveJobsSection.tsx")).toContain("w(`jc.${j.category}`, jobCategoryLabel(j.category))");
  });
});

describe("DEC-034: Declutter can open your saved searches, and a search saved earlier shows as saved", () => {
  it("DEC-034: My Declutter ends with a Saved searches row to the list, in both languages", () => {
    const menu = withSavedSearchesRow({ title: "My Declutter", items: declutterMineItems([{ value: "buying", label: "Buying" }], 0, () => "") }, enDeclutter["decl.mine.savedSearches"]);
    const last = menu.items[menu.items.length - 1];
    expect(last).toMatchObject({ label: "Saved searches", to: "/profile?tab=saved_searches" });
    expect(esDeclutter["decl.mine.savedSearches"]).toBe("Búsquedas guardadas");
    expect(src("src/components/declutter/DeclutterHomeView.tsx")).toContain('mine: withSavedSearchesRow(mine, tr("decl.mine.savedSearches"))');
  });
  it("DEC-034: a search saved on an earlier visit shows the Search saved pill without a tap", async () => {
    h.rows = [{ id: "s1", name: "x", section: "declutter", query: "chair", category: null, min_budget: null, max_budget: null, radius_miles: null, parish: null, location_keyword: null, notify_enabled: true, notify_email: true, last_seen_at: null, created_at: "2026-10-30T00:00:00Z" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const draft = { section: "declutter" as const, query: "Chair", category: null, minDollars: null, maxDollars: null, radiusMiles: null };
    render(<QueryClientProvider client={qc}><MemoryRouter><SaveSearchButton userId="u1" draft={draft} /></MemoryRouter></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId("search-saved").textContent).toBe("Search saved"));
    cleanup();
    render(<QueryClientProvider client={qc}><MemoryRouter><SaveSearchButton userId="u1" draft={{ ...draft, query: "table" }} /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByTestId("save-search")).toBeTruthy();
  });
});

describe("FTU-0214: the empty Saved searches page has buttons to start a search", () => {
  it("FTU-0214: Search jobs goes to /jobs?tab=browse and Search Declutter to /declutter", () => {
    const tab = src("src/pages/profile/SavedSearchesTab.tsx");
    expect(tab).toContain('onClick={() => navigate("/jobs?tab=browse")}>{t("ss.emptyJobs")}');
    expect(tab).toContain('onClick={() => navigate("/declutter")}>{t("ss.emptyDeclutter")}');
  });
});
