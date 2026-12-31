/**
 * Q1695: the profile tab placeholders (TAB_SHAPES in
 * src/components/profile/ProfileTabFallback.tsx) agree with the LAST prod
 * measurement of the content that replaces them.
 *
 * The loading-state refresh of 2026-11-02 01:07Z (bot PR #3963,
 * bot/refresh/loading-states 80cc9f9ff8, measured at 375 with both test
 * accounts) is what src/test/loadingStateShape.test.ts refuses: e.g.
 * /profile?tab=settings "row 166px -> 235px" five times per persona. That
 * guard reads a measurement file only the bot can produce (a browser run), so
 * until its next refresh lands this file holds the table to the numbers that
 * run recorded, with the measurer's own definitions
 * (scripts/audit/measure-loading-states.mjs describe()): rows = the body's
 * visible children (the tab header plus one per block), rowH = their median
 * height, and the jump budget is ROW_BUDGET (8px) from
 * scripts/check-loading-state-shape.mjs.
 *
 * MEASURED below = the loaded frame of that run: each group's height is the
 * distance from its <h2> landmark to the next one's minus the 12px section gap
 * (--section-gap at 375); the last group is the remainder of rowRect.h.
 */
// @mutate src/components/profile/ProfileTabFallback.tsx | settings: [{ h: 176 }, { h: 297 }, { h: 186 }, { h: 594 }, { h: 527 }, { h: 317 }, { h: 58 }, { h: 81 }], | settings: [{ h: 235 }, { h: 301 }, { h: 166 }, { h: 626 }, { h: 313 }, { h: 58 }],
// @mutate src/components/profile/ProfileTabFallback.tsx | settings: [{ h: 176 }, { h: 297 }, { h: 186 }, { h: 594 }, { h: 527 }, { h: 317 }, { h: 58 }, { h: 81 }], | settings: [{ h: 176 }, { h: 297 }, { h: 186 }, { h: 594 }, { h: 527 }, { h: 317 }, { h: 58 }],
// @mutate src/components/profile/ProfileTabFallback.tsx | instant_book: [{ h: 122 }, | instant_book: [{ h: 101 },
// @mutate src/components/profile/ProfileTabFallback.tsx | auto_tip: [{ h: 241 }], | auto_tip: [{ h: 527 }],
// @mutate src/components/profile/ProfileTabFallback.tsx |     { h: 124, media: 1 },\n    { h: 104, media: 1 },\n    { h: 170, media: 1 }, |     { h: 87, media: 1 },\n    { h: 71, media: 1 },\n    { h: 104, media: 1 },
// @mutate src/components/profile/ProfileTabFallback.tsx |     { h: 397, media: 3 }, |     { h: 267, media: 2 },
// @mutate src/components/profile/ProfileTabFallback.tsx |   credentials: [{ h: 205 }, |   credentials: [{ h: 92 },
// @mutate src/components/profile/ProfileTabFallback.tsx |   blocked: [{ h: 189 }], |   blocked: [{ h: 40 }],
// @mutate src/components/profile/ProfileTabFallback.tsx |   accessibility: [{ h: 104 }, { h: 86 }], |   accessibility: [{ h: 99 }, { h: 76 }],
// @mutate src/components/profile/ProfileTabFallback.tsx |   home_history: [{ h: 562, media: 1 }], |   home_history: [{ h: 375, media: 1 }],
import { describe, expect, it, vi } from "vitest";
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
import { TAB_SHAPES } from "@/components/profile/ProfileTabFallback";

const ROW_BUDGET = 8;
const SECTION_GAP = 12;

/** `intro`: a line the tab draws above its blocks, in the placeholder too (WhoItsFor). */
type Measured = { header: number; rows: number; rowH: number; total: number; intro?: number };
/** Loaded frame, 2026-11-02 01:07Z run, both personas identical for these tabs. */
const MEASURED: Partial<Record<keyof typeof TAB_SHAPES, Measured>> = {
  // Refresh 2026-12-29 (run 52422297028, both test accounts, #4253). The header row is 68 with the section gap taken
  // out of its foot, so 56 here; Account and security's and Licenses & insurance's is 72 (60).
  settings: { header: 56, rows: 9, rowH: 185, total: 2387.1 },
  credentials: { header: 60, rows: 6, rowH: 205, total: 872.1, intro: 38 },
  accessibility: { header: 56, rows: 3, rowH: 86, total: 269.7 },
  blocked: { header: 56, rows: 2, rowH: 189, total: 257.4 },
  // h1 header 0-57 (same landmark as Settings); rows 6, rowH 122, rowRect.h 795.1.
  instant_book: { header: 57, rows: 6, rowH: 122, total: 795.1 },
  // One block under the header: rowH is that block; rowRect.h 355.8 and 438.2.
  // Q2773: the 2026-11-07 00:57Z refresh (run 42302309191) measured 241 (rowRect.h 309.2).
  auto_tip: { header: 57, rows: 2, rowH: 241, total: 309.2 },
  // Refresh 2026-12-30 (run 52855920559, #4253). availability and str_settings carry their opening line; warnings and
  // payout_history are poster-e2e's (good standing, no bank yet). Analytics left this table: it waits as Money
  // (src/test/profileTabReserveFollowsRefresh1230.test.tsx).
  availability: { header: 56, rows: 5, rowH: 102, total: 1050.6, intro: 38 },
  subscription: { header: 56, rows: 2, rowH: 231, total: 298.5 },
  warnings: { header: 60, rows: 4, rowH: 85, total: 427.7 },
  str_settings: { header: 60, rows: 3, rowH: 72, total: 772.7, intro: 38 },
  payout_history: { header: 56, rows: 2, rowH: 90, total: 157.7 },
  // Same run: h2 landmarks 99, 235, 350.7, 775.8; the Delete account row is the seventh.
  security: { header: 60, rows: 7, rowH: 124, total: 1236.8 },
  // Refresh 2026-12-30: helper-e2e (no record): one block under the 72px header; rowRect.h 633.9. poster-e2e's
  // record is a long list that grows below (byDesign, the 09-19 screenful ruling).
  home_history: { header: 60, rows: 2, rowH: 562, total: 633.9 },
};

/** Avatar/icon circles in the loaded frame (the measurer's media count; the header draws none, as the loading
 *  frame's count shows). The check refuses a difference of more than 1. */
const MEDIA: Partial<Record<keyof typeof TAB_SHAPES, number>> = {
  // Refresh 2026-12-29 (run 52422297028): 7 in the loading frame -> 8 loaded (the Delete account row's icon).
  security: 8,
};

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe("Q1695: profile tab placeholders match the last prod measurement", () => {
  it("covers at least one tab (never passes on an empty table)", () => {
    expect(Object.keys(MEASURED).length).toBeGreaterThan(0);
  });

  for (const [tab, n] of Object.entries(MEDIA) as [keyof typeof TAB_SHAPES, number][]) {
    it(`${tab}: the same number of avatar/icon circles as the loaded frame (${n})`, () => {
      const drawn = (TAB_SHAPES[tab] ?? []).reduce((a, b) => a + (b.media ?? 0), 0);
      expect(Math.abs(drawn - n)).toBeLessThanOrEqual(1);
      expect(drawn).toBe(n);
    });
  }

  for (const [tab, m] of Object.entries(MEASURED) as [keyof typeof TAB_SHAPES, Measured][]) {
    it(`${tab}: same row count, median row within ${ROW_BUDGET}px, same total height within ${ROW_BUDGET}px`, () => {
      const blocks = TAB_SHAPES[tab];
      expect(blocks, `${tab} has no TAB_SHAPES entry`).toBeTruthy();
      const hs = blocks!.map((b) => (typeof b.h === "number" ? b.h : NaN));
      expect(hs.every(Number.isFinite), `${tab} uses a "fill" block`).toBe(true);
      const rowHs = [m.header, ...(m.intro ? [m.intro] : []), ...hs];
      expect(rowHs.length).toBe(m.rows);
      // The header's own box keeps its foot (a -12px margin takes the gap back), so as a ROW it is 12px more than `header`.
      expect(Math.abs(median([m.header + SECTION_GAP, ...rowHs.slice(1)]) - m.rowH)).toBeLessThanOrEqual(ROW_BUDGET);
      const total = rowHs.reduce((a, b) => a + b, 0) + SECTION_GAP * (rowHs.length - 1);
      expect(Math.abs(total - m.total)).toBeLessThanOrEqual(ROW_BUDGET);
    });
  }
});
