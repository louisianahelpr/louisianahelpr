/*
 * CLASS GUARD: a route skeleton must mirror the screen it stands in for.
 *
 * `DashboardRouteSkeleton` exists solely to hold one promise: the frame
 * painted before the /home chunk lands is the shape of the screen that
 * replaces it. Its render tests passed throughout, because a component test
 * asserts a component against ITSELF. The defect lives in the GAP between two
 * files, which is exactly where nothing was looking.
 *
 * History: measured on prod 2026-09-22 (1440, throttled, signed in), the
 * skeleton's title card (emblem + three bones) rearranged into the feed's bar
 * (search + filter, no emblem). Fixed then by mirroring DashboardTitleBar.
 * 2026-10-19 (Q2214): /home became the Home DASHBOARD (SectionScreen +
 * AppTopBar + greeting, three stat boxes, 2x2 section tiles, Coming up), and
 * the skeleton still drew the retired feed's bar, so this guard now reads the
 * skeleton against HomeDashboard, SectionScreen and AppTopBar. (Re-pointed:
 * DashboardTitleBar no longer stands on /home; the desktop
 * dashboard-title-emblem/-bell classes went with it.)
 *
 * It reads ALL the files and diffs the traits that decide the shape; it is
 * deliberately not a snapshot.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const root = join(__dirname, "..", "..");
const read = (p: string) => blankComments(readFileSync(join(root, p), "utf8"));

const SKELETON = "src/components/DashboardRouteSkeleton.tsx";
const skeleton = read(SKELETON);
const bar = read("src/components/sections/AppTopBar.tsx");
const frame = read("src/components/sections/SectionScreen.tsx");
const home = read("src/pages/home/HomeDashboard.tsx");

/** The first call of a JSX element, whitespace-collapsed. */
const call = (src: string, tag: string) => {
  const i = src.indexOf(`<${tag}`);
  expect(i, `expected a <${tag}> in the file`).toBeGreaterThan(-1);
  return src.slice(i, src.indexOf(">", i) + 1).replace(/\s+/g, " ");
};

describe("DashboardRouteSkeleton mirrors the Home dashboard (Q2214)", () => {
  it("is not vacuous: every file was read", () => {
    for (const s of [skeleton, bar, frame, home]) expect(s.length).toBeGreaterThan(500);
    expect(home).toMatch(/<SectionScreen search=\{<SectionSearchBar noun=\{t\("home\.searchNoun"\)\} home="\/search" \/>\} fab=\{<SectionCreateFab \/>\}>/);
  });

  it("wears SectionScreen's frame: the same AppShell props and column classes", () => {
    expect(call(skeleton, "AppShell")).toBe(call(frame, "AppShell"));
    expect(skeleton).toContain('className="container mx-auto px-4 lg:px-6 xl:px-6 pb-0 flex-1 min-h-0 flex flex-col overflow-hidden"');
    // The frame's gutter: 16px beside a bar that holds a search; Dashboard's bar holds one since 11-08 (design audit A D1);
    // guest Declutter's search is in its tab row since 12-21 and keeps the 16px (homeBack is its screen).
    expect(frame).toContain('className={`container mx-auto ${barSearch || homeBack ? "px-4" : "px-5"} lg:px-6 xl:px-6 pb-0 flex-1 min-h-0 flex flex-col overflow-hidden`}');
    // Dashboard's floating "+ Create" (owner 11-08) adds room under the last row (pb-[88px]); the skeleton does not scroll.
    expect(frame).toContain('<div className={`flex min-h-full flex-col gap-4 pt-1 ${fab ? "pb-[88px]" : "pb-6"}`}>');
    expect(skeleton).toContain('<div className="flex min-h-full flex-col gap-4 pt-1 pb-6">');
  });

  it("draws Dashboard's top bar: the compact top's one row (owner 11-14), the logo, the search icon (owner 11-21), the bell and the avatar", () => {
    // The compact top (owner 11-14, after Depop / Vinted) with search as just the icon (owner 11-21): ONE row, the H
    // emblem (flex-1) where a page title would be, the 44px magnifier, then the bell and the avatar
    // (src/test/compactTopRow.test.tsx). Both draw COMPACT_TOP_ROW; no full-width search pill bone any more.
    expect(bar).toMatch(/<header className=\{`\$\{COMPACT_TOP_ROW\} group\/top`\}/);
    expect(bar).toContain('<div className="flex min-w-0 flex-1 items-center group-has-[[data-search-open]]/top:hidden"><HelprMark size="sm" emblemOnly lockup to={logoTo} /></div>');
    expect(bar).toContain('<div data-testid="app-top-bar-search" className="flex min-w-0 shrink-0 justify-end has-[[data-search-open]]:flex-1">{search}</div>');
    // The emblem is 32px tall (HelprMark sm: h-8) and 256x220, so 37px wide.
    expect(read("src/components/HelprMark.tsx")).toContain('const emblemSizeMap = { sm: "h-8",');
    expect(skeleton).toMatch(/<div className=\{COMPACT_TOP_ROW\}>\s*<div className="flex min-w-0 flex-1 items-center" data-skeleton-part="logo">\s*<Skeleton className="h-8 w-\[37px\] rounded-ds-md" \/>\s*<\/div>\s*<div className="flex min-w-0 shrink-0 justify-end" data-skeleton-part="search-icon">\s*<span className="h-11 w-11 flex items-center justify-center">/);
    expect(skeleton).not.toMatch(/<Skeleton className="h-11 w-full rounded-full" \/>\s*<\/div>\s*<div className="flex items-center shrink-0">/);
    expect(home).toContain("<SectionScreen search={<SectionSearchBar");
    // The right cluster: two 44px controls, the Inbox icon (messages + notifications, owner 11-15) and the avatar ("+ Create" floats over the page).
    expect(bar).toContain('<div className="flex items-center shrink-0">');
    const cluster = skeleton.slice(skeleton.indexOf('className="flex items-center shrink-0"'));
    expect(cluster.length).toBeGreaterThan(100);
    const right = cluster.slice(0, cluster.indexOf("</div>"));
    const boxes = right.match(/<span className="h-1[01] w-1[01]|<Skeleton className="h-11 w-11 shrink-0 rounded-full" \/>/g) ?? [];
    expect(boxes).toEqual(['<span className="h-11 w-11', '<span className="h-11 w-11']);
    expect(bar).toMatch(/<TopBarInbox \/>/);
    expect(bar.match(/size="iconCompact"/g)?.length, "the avatar: 44px iconCompact (the Inbox icon is its own file)").toBe(1);
    expect(read("src/components/inbox/InboxButton.tsx")).toMatch(/size="iconCompact"/);
    // A screen with no "My …" menu (Dashboard) names the avatar You, as the rail and the page do (FTU-0171).
    // The initials the bare photo shows stay in its name either way (axe label-content-name-mismatch, WCAG 2.5.3).
    expect(bar).toMatch(/variant="ghost"\s+size="iconCompact"\s+(?:\/\/[^\n]*\s+)?aria-label=\{avatarButtonLabel\(mine \? /);
    expect(bar).toContain(' : tr("nav.you"), profile?.full_name)}');
  });

  it("then Home's body: the Next up card, Coming up, the section chips (board 7; design audit A D4; no phone greeting, owner 11-14)", () => {
    // Home: the Next up card (2026-10-20, it replaced the three stat boxes); the skeleton draws the same card.
    // The card measures and holds its own height while to-dos load (ref + a reserved minHeight style), so match
    // the tag's shell classes, not the whole tag.
    expect(home).toMatch(/<section (?:ref=\{nextUpRef\} )?data-testid="next-up" aria-label=\{t\(NEEDS_YOU_KEY\)\} className="liquid-glass p-card flex flex-col gap-1\.5"[ >]/);
    // design audit r2 #44: the card also reserves the loaded Needs-you card's height (style={{ minHeight: ... }})
    expect(skeleton).toContain('<div className="liquid-glass p-card flex flex-col gap-1.5" data-skeleton-part="next-up" style={{ minHeight: HOME_NEEDS_YOU_MIN_PX }}>');
    expect(skeleton).toMatch(/data-skeleton-part="next-up"[^>]*>[\s\S]*?<Skeleton className="h-11 w-36 mt-2 rounded-full" \/>/);
    // The section chips (owner 11-08; area 02 #20 two-column grid, 11-18): 44px pills (Button size sm is h-11).
    expect(home).toContain('<div data-section-chips="" className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">');
    expect(skeleton).toContain('<div className="grid grid-cols-2 gap-2" data-skeleton-part="tiles">');
    expect(skeleton).toMatch(/<Skeleton key=\{i\} className="h-11 w-full rounded-full" \/>/);
    // Board 7: Coming up sits ABOVE the sections in both.
    expect(home.lastIndexOf('title={t("home.comingUp")}')).toBeGreaterThan(0);
    expect(home.lastIndexOf('title={t("home.comingUp")}')).toBeLessThan(home.indexOf('aria-label={t("home.yourSections")}'));
    expect(skeleton.indexOf('data-skeleton-part="coming-up"')).toBeGreaterThan(0);
    expect(skeleton.indexOf('data-skeleton-part="coming-up"')).toBeLessThan(skeleton.indexOf('data-skeleton-part="tiles"'));
    // Same column gap as Home's stack, and (design audit r2 #40) the same 10px over the first card on a phone.
    expect(home).toContain('data-testid="home-dashboard" className={`flex flex-col gap-section${isWebDesktop ? "" : " pt-2.5"}`}');
    expect(skeleton).toContain('<div className={`flex flex-col gap-section${desktop ? "" : " pt-2.5"}`}>');
  });

  it("never draws the retired feed bar (search, filters)", () => {
    expect(skeleton).not.toMatch(/dashboard-title-emblem|dashboard-title-bell|TITLE_BAR_PADDING|DashboardSkeleton/);
  });
});

// Proof this is able to fail: each restores a real way the two drift.
// @mutate src/components/DashboardRouteSkeleton.tsx |             <div className="flex min-w-0 flex-1 items-center" data-skeleton-part="logo">\n              <Skeleton className="h-8 w-[37px] rounded-ds-md" />\n            </div> |             <div className="min-w-0 flex-1">\n              <Skeleton className="h-11 w-full rounded-full" />\n            </div>
// @mutate src/components/DashboardRouteSkeleton.tsx | data-skeleton-part="next-up" style | data-skeleton-part="stats" style
// @mutate src/components/DashboardRouteSkeleton.tsx |                 <Skeleton className="h-11 w-36 mt-2 rounded-full" /> |
// @mutate src/components/DashboardRouteSkeleton.tsx |             <div className="flex items-center shrink-0">\n              <span className="h-11 w-11 flex items-center justify-center">\n                <Skeleton className="h-6 w-6 rounded-full" />\n              </span>\n |             <div className="flex items-center shrink-0">\n
// @mutate src/components/DashboardRouteSkeleton.tsx |             <div className="flex items-center shrink-0"> |             <div className="flex items-center gap-0.5 shrink-0">
// @mutate src/components/sections/SectionScreen.tsx | ${barSearch \|\| homeBack ? "px-4" : "px-5"} | ${barSearch !== undefined ? "px-4" : "px-5"}
// @mutate src/components/DashboardRouteSkeleton.tsx |                 <Skeleton className="w-9 h-9 rounded-full" />\n              </span> |                 <Skeleton className="w-9 h-9 rounded-full" />\n              </span>\n              <span className="h-10 w-10" />
// @mutate src/components/DashboardRouteSkeleton.tsx |     <AppShell scrollable={false} contentClassName="overflow-hidden" className="bg-premium-page pt-safe-top"> |     <AppShell scrollable={false} className="bg-premium-page pt-safe-top">
