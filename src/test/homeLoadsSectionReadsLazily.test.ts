/**
 * Home's Declutter / Shops / Rentals reads load with their query, never with Home, and the refusal copy
 * (lifecycleErrors, ~100 KB raw) loads only on a refusal (AUD31-60/66, B84's /home cut; B44 10-31). Measured, local
 * vite build with land.sh's env: /home 433.93 -> 421.13 (reads) -> 407.91 (refusal copy) -> 394.28 KB gz
 * (Create sheet's shop read); the budget (scripts/perf/critical-path-budget.json) is now 394. Its +5% band would let a revert back in (a revert
 * of one chain stays inside it), so this reads the source: Home's summary and to-do modules take only TYPES from the section data modules.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

// @mutate src/pages/home/homeDashboard/needsYouTodos.ts | import type { ShopOrder } from "@/lib/shops/orders"; | import { type ShopOrder, fetchShopOrders } from "@/lib/shops/orders";
// @mutate src/lib/userBlocks.ts | const lifecycleErrors = () => loadModule(() => import("@/lib/lifecycleErrors")); | import * as lifecycleErrorsNow from "@/lib/lifecycleErrors";\nconst lifecycleErrors = async () => lifecycleErrorsNow;
// @mutate src/components/create/CreateSheet.tsx | const shopsApi = () => loadModule(() => import("@/lib/shops/api")); | import { fetchMyShopId } from "@/lib/shops/api";\nconst shopsApi = async () => ({ fetchMyShopId });
// @mutate src/hooks/useActivityData.ts | const scheduleChangeApi = () => loadModule(() => import("@/lib/scheduleChange")); | import * as scheduleChangeNow from "@/lib/scheduleChange";\nconst scheduleChangeApi = async () => scheduleChangeNow;
// @mutate src/pages/home/homeDashboard/homeFirstExtras.tsx | const CustomizeSheet = lazy(() => import("@/components/sections/CustomizeSheet").then((m) => ({ default: m.CustomizeSheet }))); | import { CustomizeSheet } from "@/components/sections/CustomizeSheet";
// @mutate src/components/inbox/TopBarInbox.tsx | loadModule(() => import("@/components/inbox/InboxButton")) | loadModule(() => import("@/components/NotificationPanel"))
// @mutate src/components/notificationPanel/NotificationBell.tsx |     const mod = await loadModule(() => import("@/components/NotificationPanel")); |     const mod = await Promise.resolve(NotificationPanelNow);
// @mutate src/components/tour/TourReplayHost.tsx | const ShortTour = lazy(() => import("./ShortTour")); | import ShortTour from "./ShortTour";
// @mutate src/pages/home/HomeDashboard.tsx | import { TourReplayHost } from "@/components/tour/tourReplayOnDemand"; | import { TourReplayHost } from "@/components/tour/tourReplayOnDemand";\nimport ShortTourNow from "@/components/tour/ShortTour";\nvoid ShortTourNow;
// @mutate src/pages/home/homeDashboard/useHomeSummary.ts | const declutterApi = () => loadModule(() => import("@/lib/declutter/myReads")); | import * as declutterApiNow from "@/lib/declutter/myReads";\nconst declutterApi = async () => declutterApiNow;

const HOME_FILES = ["src/pages/home/homeDashboard/useHomeSummary.ts", "src/pages/home/homeDashboard/needsYouTodos.ts"];
// B87: Home reads Declutter through myReads, never api.ts (src/test/homeLazyReadsStayLight.test.ts).
const SECTION_DATA = ["@/lib/declutter/myReads", "@/lib/declutter/handover", "@/lib/shops/orders", "@/lib/rentals/api"];
/** On Home's path (dock unread count -> userBlocks; Activity -> scheduleChange / seriesDates); refusal copy loads on a refusal. */
const REFUSAL_COPY_SITES = ["src/lib/userBlocks.ts", "src/lib/scheduleChange.ts", "src/lib/seriesDates.ts", "src/lib/declutter/myReads.ts"];

/** Static value imports (not `import type`, not type-only specifiers) of a section data module. */
function staticValueImports(file: string, modules: string[] = SECTION_DATA): string[] {
  const src = readFileSync(resolve(__dirname, "../..", file), "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st)) continue;
    const from = (st.moduleSpecifier as ts.StringLiteral).text;
    if (!modules.includes(from)) continue;
    const c = st.importClause;
    if (!c || c.isTypeOnly) continue;
    const valueNamed = c.namedBindings && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements.some((e) => !e.isTypeOnly) : !!c.namedBindings;
    if (c.name || valueNamed) out.push(`${file}: ${from}`);
  }
  return out;
}

describe("Home loads section data code lazily", () => {
  it("useHomeSummary and needsYouTodos import no section data module statically", () => {
    expect(HOME_FILES.length).toBeGreaterThan(1);
    expect(HOME_FILES.flatMap((f) => staticValueImports(f))).toEqual([]);
  });

  it("the refusal-copy sites on Home's path load lifecycleErrors only on a refusal", () => {
    expect(REFUSAL_COPY_SITES.flatMap((f) => staticValueImports(f, ["@/lib/lifecycleErrors"]))).toEqual([]);
    for (const f of REFUSAL_COPY_SITES) expect(readFileSync(resolve(__dirname, "../..", f), "utf8"), f).toContain('import("@/lib/lifecycleErrors")');
  });

  it("the dock's Create sheet reads the member's shop through a dynamic import", () => {
    expect(staticValueImports("src/components/create/CreateSheet.tsx", ["@/lib/shops/api"])).toEqual([]);
    expect(readFileSync(resolve(__dirname, "../..", "src/components/create/CreateSheet.tsx"), "utf8")).toContain('import("@/lib/shops/api")');
  });

  // B61 (11-01): Activity's schedule reads (scheduleChange brings seriesDates and awardGate) load with their query,
  // and the Customize sheet (Sheet, Switch) loads the first time it opens. /home 386 -> 377 KB gz, local build.
  it("Activity's schedule reads and Home's Customize sheet load through dynamic imports", () => {
    const lazyAt: [string, string][] = [
      ["src/hooks/useActivityData.ts", "@/lib/scheduleChange"],
      ["src/hooks/useActivityData.ts", "@/lib/scheduleClashes"],
      ["src/pages/home/homeDashboard/homeFirstExtras.tsx", "@/components/sections/CustomizeSheet"],
    ];
    for (const [f, m] of lazyAt) {
      expect(staticValueImports(f, [m]), f).toEqual([]);
      expect(readFileSync(resolve(__dirname, "../..", f), "utf8"), f).toContain(`import("${m}")`);
    }
  });

  // B65 (11-01): the bell's panel and the first run's screens leave Home's first load. Every title bar draws the
  // light NotificationBell (the trigger and the shared count) and swaps the panel in once the page settles or on a
  // tap; Home keeps only the first run's gate and loads its picker and coach marks when the gate opens.
  // /home 377 -> 344 KB gz (70 -> 62 chunks), /browse 358 -> 351, local build.
  it("the bell's panel and the first run's screens load through dynamic imports", () => {
    const TITLE_BARS = ["src/components/sections/AppTopBar.tsx", "src/components/dashboard/DashboardTitleBar.tsx", "src/components/DesktopTopNav.tsx", "src/components/admin/AdminTopBar.tsx"];
    expect(TITLE_BARS.length).toBeGreaterThan(3);
    for (const f of TITLE_BARS) {
      expect(staticValueImports(f, ["@/components/NotificationPanel"]), f).toEqual([]);
      // DashboardTitleBar's DEFAULT bell never renders on /browse (its one caller passes `trailing`), so it keeps main's
      // lazy NotificationPanel (B47, browseFirstPaintLoadsOverlaysLazily); either way the panel is off the first load.
      const src = readFileSync(resolve(__dirname, "../..", f), "utf8");
      if (f === "src/components/dashboard/DashboardTitleBar.tsx") expect(src, f).toContain('lazy(() => import("@/components/NotificationPanel"))');
      // The section bar loads the bell itself on its own (Q2705, 11-14): a guest's Declutter Browse never draws it.
      // The Inbox icon (owner 11-15) replaced the section bar's and the desktop bar's bell; it never imports the panel.
      // Its loader moved to the shared TopBarInbox with the phone back-arrow bar (V-332, 12-22).
      else if (f === "src/components/sections/AppTopBar.tsx") expect(readFileSync(resolve(__dirname, "../..", "src/components/inbox/TopBarInbox.tsx"), "utf8"), f).toContain('loadModule(() => import("@/components/inbox/InboxButton"))');
      else if (f === "src/components/DesktopTopNav.tsx") expect(src, f).toContain('from "@/components/inbox/InboxButton"');
      else expect(src, f).toContain('from "@/components/notificationPanel/NotificationBell"');
    }
    const bell = "src/components/notificationPanel/NotificationBell.tsx";
    expect(staticValueImports(bell, ["@/components/NotificationPanel"])).toEqual([]);
    expect(readFileSync(resolve(__dirname, "../..", bell), "utf8")).toContain('loadModule(() => import("@/components/NotificationPanel"))');
    const host = "src/components/tour/TourReplayHost.tsx";
    expect(staticValueImports(host, ["./ShortTour"])).toEqual([]);
    expect(readFileSync(resolve(__dirname, "../..", host), "utf8")).toContain('lazy(() => import("./ShortTour"))');
    expect(staticValueImports("src/pages/home/HomeDashboard.tsx", ["@/components/tour/ShortTour"])).toEqual([]);
    expect(readFileSync(resolve(__dirname, "../..", "src/pages/home/HomeDashboard.tsx"), "utf8")).toContain('from "@/components/tour/tourReplayOnDemand"');
    // Q178: the host itself loads only once /home?tour=1 arrives.
    expect(readFileSync(resolve(__dirname, "../..", "src/components/tour/tourReplayOnDemand.tsx"), "utf8")).toContain('import("./TourReplayHost")');
  });

  it("the reads are still made (dynamic imports present)", () => {
    const all = HOME_FILES.map((f) => readFileSync(resolve(__dirname, "../..", f), "utf8")).join("\n");
    for (const m of SECTION_DATA) expect(all, m).toContain(`import("${m}")`);
  });
});
