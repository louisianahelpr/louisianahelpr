/**
 * EVERY SEARCH FIELD IN THE APP IS CHECKED IN A REAL BROWSER — inventory from
 * source, minus what the browser specs drive, is empty.
 *
 * OWNER, 2026-10-01, from the iOS app: "Check the x's on the search bars
 * globally bc the ones in the app are the same way", and "Search should not
 * cover the page titles in app."
 *
 * The browser half lives in two specs that each list their surfaces with the
 * component `file` that renders them:
 *   - e2e/prod-audit/search-x-off-center-press.spec.ts — the ✕ is centred in
 *     its field, stays put while pressed, and one off-centre press clears or
 *     closes the field;
 *   - e2e/prod-audit/search-keeps-title.spec.ts — the open field never
 *     covers or removes the page title.
 * Both run at 375 and 1440, Chromium and WebKit, and at 1024 (BAND_VW) for a
 * surface that renders only inside a width band neither reaches (BAND_ONLY).
 *
 * Before this file, the press spec named six surfaces by hand and nothing
 * tied that list to the app: BrowseSearchBar's PHONE bar on /home (a separate
 * render from the desktop strip the spec drove) had never been pressed at
 * 375, and nothing would have noticed a seventh search ✕.
 *
 * What is derived here, from src (comments blanked):
 *   A. every search field — an <input>/<Input>/<CommandInput> that is
 *      type="search" or whose aria-label/placeholder says "search";
 *   B. which of those files render a search ✕ (a button labelled
 *      "Close search" / "Clear search");
 *   C. every ScreenHeaderRow `expandingSearch` caller.
 * And it requires:
 *   - every ✕ file (B) has a press-spec surface that runs at 375 AND one that
 *     runs at 1440, and a title-spec surface;
 *   - every expanding-search caller (C) has a title-spec surface;
 *   - every search field with no ✕ (A minus B) is on NO_X below, exactly,
 *     with its reason — and the native WebKit ✕ stays hidden, or every one
 *     of them would grow an unchecked ✕.
 */
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | close: `[data-feed-strip] ${CLOSE}`,\n    minWidth: 900, | close: `[data-feed-strip] ${CLOSE}`,
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | name: "legal", file: "src/pages/info/Legal.tsx", | name: "legal", file: "src/pages/info/Legal.ts",
// @mutate e2e/prod-audit/search-keeps-title.spec.ts | name: "messages", file: "src/components/messages/ConversationList.tsx", | name: "messages", file: "src/components/messages/ConversationList.ts",
// @mutate src/index.css | input[type="search"]::-webkit-search-cancel-button, | input[type="search"]::-webkit-search-cancelled,
// @mutate src/components/admin/AdminUsers.tsx | aria-label="Clear search" | aria-label="Clear"
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | close: `[data-section-search-bar] ${CLOSE}`,\n    maxWidth: 899,\n  },\n  {\n    // Owner 11-08 | close: `[data-section-search-bar] ${CLOSE}`,\n  },\n  {\n    // Owner 11-08
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | field: '[data-section-search-bar] input[aria-label="Search Declutter"]',\n    maxWidth: 899, | field: '[data-section-search-bar] input[aria-label="Search Declutter"]',
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | close: CLOSE,\n    minWidth: 900,\n    maxWidth: 1139, | close: CLOSE,\n    minWidth: 900,
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | if ((vw === BAND_VW) !== bandOnly(s)) continue; | if (vw === BAND_VW && !bandOnly(s)) continue;
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | name: "messages-one-pane", file: "src/components/messages/ConversationList.tsx", | name: "messages-one-pane", file: "src/components/messages/MessagesSearchRow.tsx",
// @mutate e2e/prod-audit/search-x-off-center-press.spec.ts | name: "admin-command-palette", file: "src/components/admin/AdminCommandPalette.tsx", | name: "admin-command-palette", file: "src/components/admin/AdminCommandPalette.ts",
import { describe, expect, it } from "vitest";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { readdirSync } from "./helpers/trackedFiles";
import { en } from "@/lib/i18n/en";
import { HUB_WORDS } from "@/content/holidayHub/holidayHubWords";

const ROOT = path.resolve(__dirname, "..", "..");
const SRC = path.join(ROOT, "src");
const PRESS_SPEC = "e2e/prod-audit/search-x-off-center-press.spec.ts";
const TITLE_SPEC = "e2e/prod-audit/search-keeps-title.spec.ts";

/** Search fields that render no ✕ of their own, and why that is fine. Exact:
 * a stale entry fails, and so does a new ✕-less field missing from here. */
const NO_X: Record<string, string> = {
  // Jobs train (audit 12-16): JOB-567's admin job search is new; no ✕ of its own yet (the browser's native clear on
  // type="search" only). Giving it the Q913 "Clear search" ✕ and a press-spec row is follow-up work.
  "src/components/admin/adminJobs/AdminJobsSearch.tsx": "JOB-567 admin job search (12-16): native type=search clear only; Q913 ✕ and press-spec row to follow",
  // Q913 (owner, 2026-10-07): the six admin fields listed here got a clear ✕
  // and joined the press spec.
  // Landing redesign (2026-10-20): the hero search is signed-out only (a signed-in
  // visitor is sent to /home) and both browser specs drive signed in, so it has
  // no ✕ to press yet; it filters nothing in place, it navigates on submit.
  // Q2242 (lead ruling, 2026-10-20): no ✕ — a submit box that navigates, not a live filter.
  "src/components/landing/HeroSection.tsx": "landing hero search: a submit box that navigates, not a live filter; no ✕ by decision (Q2242)",
  // TRAIN24 (2026-10-20): J1's Post a job screen 1 filtered the category groups live with no ✕ (Q2260);
  // 2026-11-02 it got a "Clear search" ✕ and joined the press spec.
  // Owner 2026-11-18: the gift guides' menu search (public /gift-guides pages, signed out like the hero, so the
  // signed-in press specs never reach it). A native type="search" box: the browser's own clear control empties it.
  // Fix queue Q4-05 (FTU-1617, 2026-12-03): the 404 page carries the landing's search box (the same heroSearchTargets
  // submit), so it follows the hero's ruling.
  "src/pages/info/NotFound.tsx": "the 404's copy of the landing hero search (FTU-1617, Q4-05): a submit box that navigates to /search, not a live filter; no ✕ by the hero's decision (Q2242)",
  "src/pages/info/giftGuides/GiftGuideShare.tsx": "gift guides search (the slim tool row under every title since the 11-18 PM redesign; was the menu search in GiftGuidesSidebar): public signed-out pages the signed-in press specs never open; native type=search clear (owner 2026-11-18)",
  "src/pages/info/giftGuides/fun/GuidePicksPicker.tsx": "the Gift planner's From our guides picker (owner 2026-11-21): a search in a dialog on a public signed-out page the signed-in press specs never open; native type=search clear, like the gift guides search above",
};

/** ✕ files that render ONLY below the desktop breakpoint, so the press spec
 * can drive them at 375 alone. Exact: a stale entry fails, and each one's
 * surface must say `maxWidth: 899`. */
// Empty since 2026-10-19: Jobs > Browse's phone-only compact row became the shared SectionSearchRow,
// whose ✕ is also pressed at 1440 (Declutter, Shops, Homes show it at every width).
const PHONE_ONLY: Record<string, string> = {
  // Owner 11-08 (the Vinted header): the phone's "Search Declutter" bar; the desktop website keeps its row's search.
  "src/components/sections/SectionSearchBar.tsx": "the phone section header's search bar only (owner 11-08); desktop keeps each section's own search",
};

/** ✕ files that render ONLY at the desktop breakpoint, so the press spec
 * drives them at 1440 alone. Exact: a stale entry fails, and each one's
 * surface must say `minWidth: 900`. */
const DESKTOP_ONLY: Record<string, string> = {
  // Q2205 (2026-10-19): the phone /home bar that also rendered BrowseSearchBar
  // left with the old Home feed; its one caller is Jobs > Browse's desktop feed
  // strip (Dashboard renders the strip only when isWebDesktop).
  "src/components/dashboard/browseTasksToolbar/BrowseSearchBar.tsx": "desktop feed strip only; phone uses the compact row",
  // Owner 11-08 (the Vinted header): every phone section search is the top bar's open field (SectionSearchBar); the icon
  // that opens in place is left only in the desktop website's rows (Jobs > Posted / Working by the gear, Declutter's strip).
  "src/components/sections/InlineListSearch.tsx": "desktop rows only since the Vinted header (owner 11-08); a phone searches from the top bar's field",
};

/** Every press-spec SURFACE whose screen exists only on one side of a breakpoint, by surface name, with the bounds
 * it must state. Exact both ways (lead, 2026-11-06): a bound dropped from or added to a surface fails, so a
 * phone-only search cannot quietly start pressing at 1440 (where it is not rendered and would wait 45 s and go red)
 * and a shared file's surface cannot lose its width. A surface not listed must state no bound at all. */
const SURFACE_BOUNDS: Record<string, { minWidth?: number; maxWidth?: number; why: string }> = {
  // Owner 11-08 (the Vinted header): Jobs' and Declutter's phone search is the top bar's field ([data-section-search-bar]);
  // at 900+ the desktop feed strip / section row carries search instead.
  "jobs-browse-phone": { maxWidth: 899, why: "phone header's Search jobs bar only below 900 (owner 11-08)" },
  "jobs-posted-phone": { maxWidth: 899, why: "phone header's Search posted jobs bar only below 900 (owner 11-08)" },
  "jobs-posted-search": { minWidth: 900, why: "the icon beside the gear is the desktop tabs row's (owner 11-08)" },
  "declutter-browse-phone": { maxWidth: 899, why: "phone header's Search Declutter bar only below 900 (owner 11-08)" },
  "browse-desktop-strip": { minWidth: 900, why: "desktop feed strip only (isWebDesktop)" },
  "messages-one-pane": { minWidth: 900, maxWidth: 1139, why: "one-pane web desktop only (TWO_PANE_MIN_WIDTH 1140)" },
};

/** ✕ files that render ONLY inside a width band that neither 375 nor 1440 reaches, so the press spec drives them at
 * BAND_VW (1024) alone (lead, 2026-11-06). Exact: a stale entry fails, and each one's surface must say exactly this
 * band. */
const BAND_VW = 1024;
const BAND_ONLY: Record<string, { minWidth: number; maxWidth: number; why: string }> = {
  // Board 38 / Q2231: the phone and the two-pane list (1140+, TWO_PANE_MIN_WIDTH) wear the permanent
  // MessagesSearchRow; only the one-pane web desktop keeps the magnifier that opens a field with a "Close search" ✕.
  "src/components/messages/ConversationList.tsx": { minWidth: 900, maxWidth: 1139, why: "one-pane web desktop only (900-1139)" },
};

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "test") continue;
      out.push(...walk(p));
    } else if (name.endsWith(".tsx") && !/\.test\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

const rel = (p: string) => path.relative(ROOT, p).split(path.sep).join("/");
/** A `t("key")` call reads as its English words, so a field whose label moved into the dictionary (chat screens,
 * 10-30) is still seen as the search field it is. A key with no English stays as written. */
const english = en as Record<string, string>;
const withEnglish = (src: string) => src.replace(/\bt\("([\w.]+)"\)/g, (call, key: string) => (key in english ? JSON.stringify(english[key]) : call));
/** The Holiday Hub's words moved to their own list for its Spanish (FTU-1507): `{W.key}` there reads as its English too. */
const hubWords = HUB_WORDS as unknown as Record<string, unknown>;
const withHubEnglish = (file: string, src: string) =>
  file.startsWith("src/pages/info/holidays/")
    ? src.replace(/\{W\.(\w+)\}/g, (as, key: string) => (typeof hubWords[key] === "string" ? JSON.stringify(hubWords[key]) : as))
    : src;
const sources = walk(SRC).map((p) => ({ file: rel(p), src: withHubEnglish(rel(p), withEnglish(blankComments(readFileSync(p, "utf8")))) }));

/** The attribute text of each opening tag, braces balanced (JSX values hold `>`). */
function openingTags(src: string, names: string[]): { name: string; attrs: string }[] {
  const out: { name: string; attrs: string }[] = [];
  const re = new RegExp(`<(${names.join("|")})\\b`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push({ name: m[1], attrs: src.slice(m.index + m[0].length, i) });
  }
  return out;
}

const isSearchField = (t: { name: string; attrs: string }) =>
  t.name === "CommandInput" ||
  /\btype="search"/.test(t.attrs) ||
  /\b(aria-label|placeholder)=\{?["`'][^"`']*\bsearch/i.test(t.attrs);

const SEARCH_FIELD_FILES = sources
  .filter((s) => openingTags(s.src, ["input", "Input", "CommandInput"]).some(isSearchField))
  .map((s) => s.file)
  .sort();
const X_FILES = sources
  .filter((s) => /"(Close|Clear) search"/.test(s.src))
  .map((s) => s.file)
  .sort();
/** ✕ files whose field OPENS (a "Close search" ✕ that leaves the search). A
 * file whose only ✕ is "Clear search" is a permanent field (Q913's admin
 * filter boxes): nothing opens, so there is no title for it to cover. */
const OPENING_X_FILES = sources
  .filter((s) => /"Close search"/.test(s.src))
  .map((s) => s.file)
  .sort();
const EXPANDING_CALLERS = sources
  .filter((s) => s.file !== "src/components/ui/ScreenHeaderRow.tsx" && /\bexpandingSearch=\{/.test(s.src))
  .map((s) => s.file)
  .sort();

type Surface = { name: string; file: string; minWidth?: number; maxWidth?: number };

/** The spec's SURFACES entries, each up to the next `name:`. */
function specSurfaces(spec: string): Surface[] {
  const src = blankComments(readFileSync(path.join(ROOT, spec), "utf8"));
  const start = src.indexOf("const SURFACES");
  expect(start, `${spec}: no SURFACES list`).toBeGreaterThan(-1);
  const body = src.slice(start, src.indexOf("\n];", start));
  const chunks = body.split(/(?=\bname: ")/).slice(1);
  return chunks.map((c) => {
    const num = (k: string) => {
      const m = c.match(new RegExp(`\\b${k}: (\\d+)`));
      return m ? Number(m[1]) : undefined;
    };
    return {
      name: c.match(/^name: "([^"]+)"/)![1],
      file: c.match(/\bfile: "([^"]+)"/)?.[1] ?? "",
      minWidth: num("minWidth"),
      maxWidth: num("maxWidth"),
    };
  });
}

/** The specs run a surface that names BOTH bounds at BAND_VW alone, and every other surface at 375 / 1440 alone. */
const bandSurface = (s: Surface) => !!s.minWidth && !!s.maxWidth;
const runsAt = (s: Surface, vw: number) =>
  (bandSurface(s) ? vw === BAND_VW : vw !== BAND_VW) && (s.minWidth ?? 0) <= vw && (s.maxWidth ?? Infinity) >= vw;

function specRunsBothWidthsAndEngines(spec: string) {
  const src = blankComments(readFileSync(path.join(ROOT, spec), "utf8"));
  expect(src, `${spec} must loop both engines`).toMatch(/for \(const engine of \["chromium", "webkit"\]/);
  expect(src, `${spec} must loop 375, the band width and 1440`).toMatch(/for \(const vw of \[375, BAND_VW, 1440\]/);
  expect(src, `${spec}: BAND_VW must be ${BAND_VW}`).toContain(`const BAND_VW = ${BAND_VW};`);
  expect(src, `${spec}: band surfaces must run at BAND_VW alone, the rest never there`).toMatch(
    /if \(\(vw === BAND_VW\) !== bandOnly\(s\)\) continue;/,
  );
  expect(src, `${spec}: bandOnly must mean both bounds`).toContain("const bandOnly = (s: { minWidth?: number; maxWidth?: number }) => !!s.minWidth && !!s.maxWidth;");
}

describe("every search field is driven in a real browser (inventory minus checked = empty)", () => {
  it("the source inventory is what it is (exact counts, both directions)", () => {
    // Measured 2026-10-01: 12 search fields in 12 files; 6 render a ✕; 3
    // expanding header searches. Q913 (2026-10-07): all 12 render a ✕, 6 of
    // them (the admin boxes) a "Clear search" one on a permanent field.
    // +1 2026-10-19: Homes Browse's slim City or ZIP row (RentBrowse.tsx), a permanent field with a "Clear search" ✕.
    // 2026-10-19: +2, the section dashboards' permanent Browse rows (Jobs, Declutter).
    // 2026-10-19 (Q2205): -2, PostsHeader / JobsHeader left with the old My Posts / My Jobs pages.
    // 2026-10-19 (shared section shell): -2, the Jobs, Declutter and Homes Browse rows became ONE
    // shared SectionSearchRow (Shops' new search uses it too): 3 files out, 1 in.
    // 2026-10-20: +1, the landing's hero search (HeroSection, on NO_X).
    // 2026-10-20 (TRAIN24): +1, Post a job's category search (JobCategoryGroups, on NO_X, Q2260).
    // 2026-10-21: +1, /search (board 89, SearchPage), a permanent field with a "Clear search" ✕.
    // 2026-11-02 (Q2260): JobCategoryGroups moved from NO_X to the ✕ files (count unchanged).
    // 2026-10-27: +1, Jobs > Posted / Working's in-place search (InlineListSearch), an opening field with a "Close search" ✕.
    // 2026-11-04: -1, AdminSubscriptions retired with memberships.
    // 2026-11-06 (Q806): +1, the inbox's permanent search row moved out of ConversationList into MessagesSearchRow
    // (ConversationList keeps its one-pane desktop field, so both files count).
    // 2026-11-07 (owner, Vinted review): +1, the Sell form's category drill-down (CategoryDrillDown), a permanent
    // field with a "Clear search" ✕.
    // 2026-11-08 (owner, Vinted header): +1, Declutter's phone "Search Declutter" bar (SectionSearchBar), a permanent
    // field with a "Clear search" ✕ (Declutter's phone InlineListSearch left; the file still serves desktop and Jobs).
    // 2026-11-09 (F034, owner UI audit): +1, the Help center's "Search help" (HelpCenter), a permanent field with a
    // "Clear search" ✕.
    // 2026-11-18 (owner): +1, the gift guides' search (GiftGuideShare's tool row since the 11-18 PM redesign, on NO_X).
    // 2026-11-21 (owner): +1, the Gift planner's "Search gifts" in its From our guides picker (GuidePicksPicker, on NO_X).
    // 2026-11-21 (owner pop-up, search is just the icon): +1, Find a Helpr's town field (FindHelprs), now type="search"
    // and opened from its magnifier, with a "Close search" ✕. Every icon-first field's ✕ became "Close search".
    // 2026-11-21 (owner, holiday fixes 1121d): +1, the Holiday Hub's "Search lights and events" (HolidayHub), opened from
    // its plain magnifier, with a "Close search" ✕.
    // 2026-12-03 (fix queue Q4-05, FTU-1617): +1, the 404 page's copy of the landing hero search (NotFound, on NO_X).
    // 2026-12-16 (jobs train, JOB-567): +1, Admin > Jobs search by title or id (AdminJobsSearch, on NO_X).
    expect(SEARCH_FIELD_FILES.length, SEARCH_FIELD_FILES.join("\n")).toBe(24);
    expect(X_FILES, "files rendering a search ✕").toEqual([
      "src/components/admin/AdminCommandPalette.tsx",
      "src/components/admin/AdminNotificationLogs.tsx",
      "src/components/admin/AdminReferrals.tsx",
      "src/components/admin/AdminUsers.tsx",
      "src/components/admin/settings/AdminUserSearchField.tsx",
      "src/components/dashboard/browseTasksToolbar/BrowseSearchBar.tsx",
      "src/components/declutter/CategoryDrillDown.tsx",
      "src/components/messages/ConversationList.tsx",
      "src/components/messages/MessagesSearchRow.tsx",
      "src/components/postjob/JobCategoryGroups.tsx",
      "src/components/profile/SavedHelpersTab.tsx",
      "src/components/sections/InlineListSearch.tsx",
      "src/components/sections/SectionSearchBar.tsx",
      "src/components/sections/SectionSearchRow.tsx",
      "src/pages/helprs/FindHelprs.tsx",
      "src/pages/info/HelpCenter.tsx",
      "src/pages/info/Legal.tsx",
      "src/pages/info/holidays/HolidayHub.tsx",
      "src/pages/search/SearchPage.tsx",
    ]);
    expect(EXPANDING_CALLERS).toEqual([
      "src/components/messages/ConversationList.tsx",
    ]);
  });

  it("every file with a search ✕ also has a search field (no orphan ✕ the scan cannot see)", () => {
    expect(X_FILES.filter((f) => !SEARCH_FIELD_FILES.includes(f))).toEqual([]);
  });

  it("every search ✕ is pressed at 375 AND at 1440 by the press spec", () => {
    specRunsBothWidthsAndEngines(PRESS_SPEC);
    const surfaces = specSurfaces(PRESS_SPEC);
    expect(surfaces.length).toBeGreaterThanOrEqual(X_FILES.length);
    for (const s of surfaces) expect(s.file, `${PRESS_SPEC}: surface "${s.name}" names no existing file`).toSatisfy((f: string) => X_FILES.includes(f));
    const missing: string[] = [];
    for (const f of Object.keys(PHONE_ONLY)) {
      expect(X_FILES, `PHONE_ONLY entry ${f} renders no search ✕ — remove it`).toContain(f);
      const own = surfaces.filter((s) => s.file === f);
      expect(own.length, `${f}: no press-spec surface`).toBeGreaterThan(0);
      for (const s of own) expect(s.maxWidth, `${s.name}: a PHONE_ONLY surface must say maxWidth: 899`).toBe(899);
    }
    for (const f of Object.keys(DESKTOP_ONLY)) {
      expect(X_FILES, `DESKTOP_ONLY entry ${f} renders no search ✕ — remove it`).toContain(f);
      expect(PHONE_ONLY[f], `${f} cannot be both phone-only and desktop-only`).toBeUndefined();
      const own = surfaces.filter((s) => s.file === f);
      expect(own.length, `${f}: no press-spec surface`).toBeGreaterThan(0);
      for (const s of own) expect(s.minWidth, `${s.name}: a DESKTOP_ONLY surface must say minWidth: 900`).toBe(900);
    }
    for (const [f, band] of Object.entries(BAND_ONLY)) {
      expect(X_FILES, `BAND_ONLY entry ${f} renders no search ✕ — remove it`).toContain(f);
      expect(PHONE_ONLY[f] ?? DESKTOP_ONLY[f], `${f} cannot be band-only and phone- or desktop-only`).toBeUndefined();
      const own = surfaces.filter((s) => s.file === f);
      expect(own.length, `${f}: no press-spec surface`).toBeGreaterThan(0);
      for (const s of own) expect([s.minWidth, s.maxWidth], `${s.name}: a BAND_ONLY surface must say its band`).toEqual([band.minWidth, band.maxWidth]);
      expect(band.minWidth <= BAND_VW && BAND_VW <= band.maxWidth, `${f}: BAND_VW ${BAND_VW} is outside its band`).toBe(true);
    }
    for (const s of surfaces.filter(bandSurface)) expect(BAND_ONLY[s.file], `${s.name} names a band but its file is not on BAND_ONLY`).toBeDefined();
    // Every surface states exactly its listed bounds (none when unlisted), and every listed surface exists.
    expect(Object.keys(SURFACE_BOUNDS).length, "SURFACE_BOUNDS floor").toBeGreaterThan(3);
    for (const name of Object.keys(SURFACE_BOUNDS)) expect(surfaces.map((s) => s.name), `SURFACE_BOUNDS entry ${name} is no press-spec surface — remove it`).toContain(name);
    for (const s of surfaces) {
      const want = SURFACE_BOUNDS[s.name];
      expect({ minWidth: s.minWidth, maxWidth: s.maxWidth }, `${s.name}: stated width bounds differ from SURFACE_BOUNDS`).toEqual({
        minWidth: want?.minWidth,
        maxWidth: want?.maxWidth,
      });
    }
    for (const f of X_FILES) {
      for (const vw of PHONE_ONLY[f] ? [375] : DESKTOP_ONLY[f] ? [1440] : BAND_ONLY[f] ? [BAND_VW] : [375, 1440]) {
        if (!surfaces.some((s) => s.file === f && runsAt(s, vw))) missing.push(`${f} @${vw}`);
      }
    }
    expect(missing, `search ✕s the press spec never presses`).toEqual([]);
  });

  it("every opening search (✕ files and expanding header searches) is in the title spec", () => {
    specRunsBothWidthsAndEngines(TITLE_SPEC);
    const surfaces = specSurfaces(TITLE_SPEC);
    const files = new Set(surfaces.map((s) => s.file));
    const want = [...new Set([...OPENING_X_FILES, ...EXPANDING_CALLERS])].sort();
    expect(want.filter((f) => !files.has(f)), `searches the title spec never opens`).toEqual([]);
    expect([...files].filter((f) => !want.includes(f)), `title-spec surfaces naming a file with no opening search`).toEqual([]);
  });

  // Six before Q913; four since Q2205 (PostsHeader / JobsHeader left with the old My Posts / My Jobs pages);
  // five since 2026-10-27 (Jobs > Posted / Working's search opens in place: InlineListSearch); ten since owner 11-21
  // (search is just the icon): the section bar and row, the inbox row, Help and Find a Helpr open from a magnifier;
  // eleven with the Holiday Hub's search icon (holiday fixes 1121d).
  it("the opening searches are exactly these eleven (a permanent field is not one)", () => {
    expect(OPENING_X_FILES).toEqual([
      "src/components/dashboard/browseTasksToolbar/BrowseSearchBar.tsx",
      "src/components/messages/ConversationList.tsx",
      "src/components/messages/MessagesSearchRow.tsx",
      "src/components/profile/SavedHelpersTab.tsx",
      "src/components/sections/InlineListSearch.tsx",
      "src/components/sections/SectionSearchBar.tsx",
      "src/components/sections/SectionSearchRow.tsx",
      "src/pages/helprs/FindHelprs.tsx",
      "src/pages/info/HelpCenter.tsx",
      "src/pages/info/Legal.tsx",
      "src/pages/info/holidays/HolidayHub.tsx",
    ]);
  });

  it("every search field without a ✕ is accounted for, exactly", () => {
    const noX = SEARCH_FIELD_FILES.filter((f) => !X_FILES.includes(f));
    expect(noX).toEqual(Object.keys(NO_X).sort());
  });

  it("the native WebKit search ✕ stays hidden (else every type=search field grows an unchecked one)", () => {
    const css = blankComments(readFileSync(path.join(SRC, "index.css"), "utf8"));
    const m = css.match(/([^{}]*)\{([^{}]*)\}/g)?.find((r) => r.includes("::-webkit-search-cancel-button"));
    expect(m, "no rule targets ::-webkit-search-cancel-button").toBeDefined();
    expect(m!).toMatch(/display:\s*none/);
  });
});
