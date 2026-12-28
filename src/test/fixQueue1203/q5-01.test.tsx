/**
 * Fix queue 1203, packet Q5-01 (Declutter: browse, search, filters, map and saved searches).
 *
 * DEC-026 notice links ?view=sales|bought|cart start their own tab's chunk. DEC-027 the map pin preview loads a 64px
 * thumb. DEC-032 an empty phone map has the list's ways out. DEC-020 gone saved items can be cleared. FTU-0734 the
 * Saved list / free-ask list / save toast / guest seller card have Spanish. DEC-030 the save-search sheet says Off when
 * Wanted matches are off. FTU-0230 the email line no longer says "Once a day". DEC-022 accents fold in search.
 * DEC-038 swapped letters get the typo help. DEC-025 test saves are left out of heart counts (PGlite proof:
 * src/test/pglite/q5-01SearchAccentsTestSaves.pglite.mjs, run below).
 *
 * @mutate src/boot/declutterRoute.ts |   if (["selling", "mine", "sales"].includes(view ?? "")) return | if (["selling", "mine"].includes(view ?? "")) return
 * @mutate src/components/declutter/DeclutterMapItemLink.tsx | retrySrc={photoPublicUrl(cover.get(row.item.id)!)} width={THUMB_PHOTO_PX} | width={THUMB_PHOTO_PX}
 * @mutate src/components/declutter/DeclutterMap.tsx |             {emptyActions} |
 * @mutate src/components/declutter/DeclutterWatching.tsx | goneIds.forEach((id) => toggleWatch({ id, on: false })) | undefined
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx | {paused ? t("srch.ss.paused") : t("srch.ss.on")} | {paused ? t("srch.ss.paused") : t("srch.ss.off")}
 * @mutate src/lib/declutter/searchMatch.ts |   return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); |   return s.toLowerCase();
 * @mutate src/lib/declutter/searchMatch.ts | (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) | false
 * @mutate supabase/migrations/20261212021000_ftud_m6_sale_real_percent.sql |               AND NOT public.is_test_member(w.user_id)), | ),
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { newestFunction } from "../helpers/parityReaders";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { closeSearch, matchesSearch, searchWords } from "@/lib/declutter/searchMatch";
import "@/lib/i18n/enSearch";
import "@/lib/i18n/enAccount";

const h = vi.hoisted(() => ({ unwatched: [] as string[], hold: null as Promise<void> | null, gone: [] as { item_id: string; title: string | null; reason: "sold" | "gone" }[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "ready" }));
vi.mock("@/components/browseMap/useMapLayersSync", () => ({ useMapFollowsTheme: () => {} }));
vi.mock("@/components/browseMap/MapLayers", () => ({ laRegion: () => ({}), fitToPins: () => {} }));
vi.mock("@/components/browseMap/mapkitRuntime", () => ({
  colorSchemeFor: () => "light",
  regionFromBounds: () => ({}),
  getMapKit: () => ({
    Map: class {
      element = document.createElement("div"); // DB pins under a bubble leave the tab order (usePinFocusability reads it)
      annotations = [];
      addAnnotations = () => {};
      removeAnnotations = () => {};
      addEventListener = () => {};
      removeEventListener = () => {};
      destroy = () => {};
    },
    FeatureVisibility: { Hidden: "hidden" },
  }),
}));
vi.mock("@/lib/savedSearches", async (orig) => ({
  ...(await orig<object>()),
  fetchPaused: async () => false,
}));
vi.mock("@/lib/declutter/api", () => ({
  fetchPhotos: async () => [],
  fetchWatching: async () => ["live1", "gone1", "gone2"],
  fetchWatchGone: async () => h.gone,
  fetchWatchedItems: async () => { await h.hold; return [{ id: "live1", title: "Brass lamp", status: "live", current_price_cents: 2000, category: "home_decor" }]; },
  fetchMyCart: async () => [],
  setWatch: async (id: string, on: boolean) => { if (!on) h.unwatched.push(id); return "ok"; },
  photoPublicUrl: (p: string) => `/photos/${p}`, photoCardUrl: (p: string) => `/photos/${p}`, CARD_PHOTO_PX: 480,
}));
vi.mock("@/components/declutter/DeclutterMineViews", () => ({ __chunk: "mine" }));
vi.mock("@/components/declutter/DeclutterBuyingViews", () => ({ __chunk: "buying" }));
vi.mock("@/components/declutter/DeclutterBrowseView", () => ({ __chunk: "browse" }));

import { declutterTabChunkFor } from "@/boot/declutterRoute";
import { MapEmptyActions } from "@/components/declutter/DeclutterBrowseWanted";
import DeclutterMap from "@/components/declutter/DeclutterMap";
import { WatchingList } from "@/components/declutter/DeclutterWatching";
import { SaveSearchSheet } from "@/components/savedSearches/SaveSearchSheet";
import { rowSummary, type SavedSearch } from "@/lib/savedSearches";
import { OLD_DECLUTTER_VIEWS } from "@/lib/declutter/tabs";

const root = process.cwd();
const src = (p: string) => blankComments(readFileSync(join(root, p), "utf8"));
const chunkName = async (search: string): Promise<string[]> => {
  const fn = declutterTabChunkFor(search);
  if (!fn) return [];
  const got = await fn();
  return (Array.isArray(got) ? got : [got]).map((m) => (m as { __chunk: string }).__chunk).sort();
};
const wrap = (el: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>
);

afterEach(() => { cleanup(); h.unwatched.length = 0; h.gone = []; h.hold = null; });

describe("DEC-026: notice links start their own tab's chunk", () => {
  it("DEC-026: sales starts Selling, bought starts Buying, cart starts both, like offers", async () => {
    expect(await chunkName("?view=sales")).toEqual(["mine"]);
    expect(await chunkName("?view=bought")).toEqual(["buying"]);
    expect(await chunkName("?view=cart")).toEqual(["buying", "mine"]);
    expect(await chunkName("?view=offers")).toEqual(["buying", "mine"]);
  });
  it("DEC-026: no old ?view= value falls through to the Browse chunk", async () => {
    expect(OLD_DECLUTTER_VIEWS.length).toBeGreaterThan(3);
    for (const v of OLD_DECLUTTER_VIEWS) expect(await chunkName(`?view=${v}`), v).not.toContain("browse");
  });
});

describe("DEC-027 / DEC-032: the map", () => {
  it("DEC-027: the pin preview asks for the square thumb, with the original as the retry", () => {
    const code = src("src/components/declutter/DeclutterMapItemLink.tsx");
    expect(code).toContain("src={squarePhotoUrl(photoPublicUrl(cover.get(row.item.id)!), THUMB_PHOTO_PX) ?? photoPublicUrl(cover.get(row.item.id)!)}");
    expect(code).toContain("retrySrc={photoPublicUrl(cover.get(row.item.id)!)} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX}");
    expect(code).not.toContain('<FallbackImg src={photoPublicUrl(');
  });

  it("DEC-032: an empty map draws the ways out beside 'No items on the map here.'", async () => {
    render(wrap(
      <DeclutterMap rows={[]} pins={new Map()} pinsLoading={false} pinsError={false} onRetry={() => {}} cover={new Map()} approximate={false}
        emptyActions={<button type="button" data-testid="way-out">Show all</button>} />,
    ));
    await waitFor(() => expect(screen.getByText("No items on the map here.")).toBeTruthy());
    expect(screen.getByTestId("way-out")).toBeTruthy();
  });

  it("DEC-032: the ways out are Show all, the near-spelling search and the Wanted link, and they act", () => {
    const onShowAll = vi.fn();
    const onNear = vi.fn();
    render(wrap(<MapEmptyActions query="lmap" category={null} guest nearSearch="lamp" onNear={onNear} onShowAll={onShowAll} />));
    fireEvent.click(screen.getByTestId("declutter-map-show-all"));
    expect(onShowAll).toHaveBeenCalled();
    fireEvent.click(document.querySelector("[data-near-search]")!);
    expect(onNear).toHaveBeenCalled();
    expect(screen.getByTestId("declutter-wanted-link")).toBeTruthy();
  });

  it("DEC-032: Browse hands them to the phone map only when a search found nothing", () => {
    const code = src("src/components/declutter/DeclutterBrowseView.tsx");
    expect(code).toContain("rows.length === 0 && searched && !desktop ?");
    expect(code).toContain("emptyActions={mapEmptyActions}");
  });
});

describe("DEC-020: saved items that are gone", () => {
  it("DEC-020: with no named rows yet, the count line has a Remove button that unsaves each gone id", async () => {
    render(wrap(<WatchingList />));
    await screen.findByText("Brass lamp");
    expect(screen.getByText("2 items you saved are no longer listed.")).toBeTruthy();
    fireEvent.click(document.querySelector("[data-watching-gone-clear]")!);
    await waitFor(() => expect(h.unwatched.sort()).toEqual(["gone1", "gone2"]));
  });

  it("DEC-020: gone rows are greyed with title and reason, Remove takes one, Clear all takes both", async () => {
    h.gone = [{ item_id: "gone1", title: "Oak chair", reason: "sold" }, { item_id: "gone2", title: null, reason: "gone" }];
    render(wrap(<WatchingList />));
    await screen.findByText("Oak chair");
    expect(screen.getByText("Sold")).toBeTruthy();
    expect(screen.getByText("An item you saved")).toBeTruthy();
    expect(screen.getByText("No longer listed")).toBeTruthy();
    expect(screen.queryByText(/no longer listed\./)).toBeNull();
    fireEvent.click(document.querySelectorAll("[data-watching-gone-clear]")[0]);
    await waitFor(() => expect(h.unwatched).toEqual(["gone1"]));
    fireEvent.click(document.querySelector("[data-watching-gone-clear-all]")!);
    await waitFor(() => expect(h.unwatched.sort()).toEqual(["gone1", "gone1", "gone2"]));
  });

  it("DEC-020: a single gone row has no Clear all", async () => {
    h.gone = [{ item_id: "gone1", title: "Oak chair", reason: "sold" }];
    render(wrap(<WatchingList />));
    await screen.findByText("Oak chair");
    expect(document.querySelector("[data-watching-gone-clear-all]")).toBeNull();
  });

  it("DEC-020: a live row has a heart that unsaves it, and a row skeleton shows while items load", async () => {
    let release = () => {};
    h.hold = new Promise<void>((r) => { release = r; });
    render(wrap(<WatchingList />));
    await waitFor(() => expect(document.querySelector("[data-watching-loading] [data-skeleton]")).toBeTruthy());
    release();
    await screen.findByText("Brass lamp");
    expect(document.querySelector("[data-watching-loading]")).toBeNull();
    fireEvent.click(document.querySelector("[data-watching-unsave]")!);
    await waitFor(() => expect(h.unwatched).toEqual(["live1"]));
  });
});

describe("FTU-0734: Spanish for the Saved list, free-ask list, save toast and guest seller card", () => {
  const es = (f: string) => readFileSync(join(root, "src/lib/i18n", f), "utf8");
  it("FTU-0734: each string the audit quoted has a Spanish twin and the screen reads it by key", () => {
    const esAll = ["esItemPage.ts", "esDeclSell.ts", "esDeclutter.ts"].map(es).join("\n");
    for (const k of ["ip.saved", "ip.heldForYou", "ip.heldForOther", "ip.notForSale", "ip.savedFailed", "dsl.free.toGive", "dsl.free.toPick", "dsl.free.asked", "dsl.free.pick", "decl.savedToast", "decl.savedToastSee", "ip.givenBy", "ip.soldBy"]) {
      expect(esAll, k).toContain(`"${k}":`);
    }
    expect(src("src/components/declutter/declutterLightActions.ts")).toContain("decl.savedToast");
    expect(src("src/components/declutter/DeclutterGuest.tsx")).toContain('wordInLang("ip.givenBy"');
  });
});

describe("DEC-030 / FTU-0230 / DEC-021: the save-search sheet", () => {
  const DRAFT = { section: "declutter" as const, query: "dresser", category: null, minDollars: null, maxDollars: null, radiusMiles: null };
  const sheet = () => render(wrap(<SaveSearchSheet open onOpenChange={() => {}} userId="u1" draft={DRAFT} />));

  it("DEC-030: Wanted matches only gates the phone alert (DEC-458), so the sheet never says Off or hides the email line", async () => {
    sheet();
    await waitFor(() => expect(screen.getByTestId("save-search-app-state").textContent).toBe("On"));
    expect(screen.queryByTestId("save-search-wanted-off-line")).toBeNull();
    expect(screen.getByTestId("save-search-email")).toBeTruthy();
  });

  it("DEC-030: the Saved searches row names the channel the search really uses, never Off", () => {
    const base = { id: "s1", user_id: "u1", section: "declutter", name: "dresser in Declutter", query: "dresser", category: null, min_budget: null, max_budget: null, radius_miles: null, notify_enabled: true, notify_email: true } as unknown as SavedSearch;
    expect(rowSummary(base).startsWith("Email")).toBe(true);
    expect(rowSummary({ ...base, notify_email: false } as SavedSearch).startsWith("App only")).toBe(true);
    expect(rowSummary(base, true).startsWith("Paused")).toBe(true);
  });

  it("FTU-0230: the email line says at most one a day, not 'Once a day', in both languages", async () => {
    sheet();
    expect(await screen.findByText("At most one a day, when something new matches")).toBeTruthy();
    expect(screen.queryByText(/Once a day/)).toBeNull();
    expect(readFileSync(join(root, "src/lib/i18n/esAccount.ts"), "utf8")).toContain('"ss.emailBody": "Uno al día como máximo, cuando aparezca algo nuevo"');
  });

  it("DEC-021: the sheet's own words are keys with Spanish twins", () => {
    const code = src("src/components/savedSearches/SaveSearchSheet.tsx");
    for (const w of ['>Tell me about new matches by<', '>Save search<', "Search saved", "Which section"]) expect(code, w).not.toContain(w);
    const es = readFileSync(join(root, "src/lib/i18n/esSearch.ts"), "utf8");
    const en = readFileSync(join(root, "src/lib/i18n/enSearch.ts"), "utf8");
    for (const k of en.match(/"srch\.ss\.[A-Za-z]+"(?=:)/g) ?? []) expect(es, k).toContain(k);
  });
});

describe("DEC-022 / DEC-038: search words", () => {
  it("DEC-022: an unaccented query finds an accented listing and the other way round", () => {
    expect(searchWords("café niño")).toEqual(["cafe", "nino"]);
    expect(matchesSearch("cafe", { title: "Café table" })).toBe(true);
    expect(matchesSearch("nino", { title: "Cuna de niño" })).toBe(true);
    expect(matchesSearch("niño", { title: "Cuna de nino" })).toBe(true);
    expect(matchesSearch("niño", { title: "Cuna de unicorn" })).toBe(false);
  });
  it("DEC-038: two swapped neighbouring letters still get 'Search for chair instead'", () => {
    const items = [{ title: "Oak chair" }, { title: "Side table" }, { title: "Brass lamp" }];
    expect(closeSearch("chiar", items)).toBe("chair");
    expect(closeSearch("tabel", items)).toBe("table");
    expect(closeSearch("lmap", items)).toBe("lamp");
    expect(closeSearch("xyzzy", items)).toBeNull();
  });
});

describe("DEC-025: the live heart count still leaves out test saves", () => {
  it("the newest declutter_item_demand (FTUD-131 restated it) keeps the test-member filter", () => {
    const b = blankSqlComments(newestFunction("declutter_item_demand").body);
    expect(b.length).toBeGreaterThan(1000);
    expect(b).toContain("AND NOT public.is_test_member(w.user_id)),");
  });
});

describe("DEC-022 / DEC-025: the SQL twin and the heart counts (PGlite)", () => {
  it("DEC-022 DEC-025: the proof script passes with the migration applied three times", () => {
    // PGlite is not a dependency (CLAUDE.md): it lives in ~/.lh-pglite on the Mac, not on the CI runner. Where it is
    // missing, the proof's shape is checked instead (it applies the migration 3x and is not skipped); where it is
    // installed, the proof runs.
    const script = join(root, "src/test/pglite/q5-01SearchAccentsTestSaves.pglite.mjs");
    if (!existsSync(join(homedir(), ".lh-pglite/node_modules/@electric-sql/pglite/dist/index.js"))) {
      const src = readFileSync(script, "utf8");
      expect(src).toContain("for (let i = 0; i < 3; i++) await db.exec(mig);");
      expect((src.match(/\bok\(/g) ?? []).length).toBeGreaterThan(8);
      expect(src).toContain("${pass} PASS / ${fail} FAIL");
      return;
    }
    const out = execFileSync("node", ["--experimental-strip-types", "src/test/pglite/q5-01SearchAccentsTestSaves.pglite.mjs"], { cwd: root, encoding: "utf8", timeout: 120000 });
    expect(out).toMatch(/ALL|\d+ PASS \/ 0 FAIL/);
    expect(out).not.toMatch(/^FAIL/m);
    expect((out.match(/^PASS/gm) ?? []).length).toBeGreaterThan(15);
  }, 120000);
});
