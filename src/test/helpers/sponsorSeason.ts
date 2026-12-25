import { afterEach, beforeEach, vi } from "vitest";

/** Noon UTC on November 30: every December giveaway day is still open. */
export const SPONSOR_SEASON_NOW = Date.UTC(2026, 10, 30, 12);

/**
 * The sponsor form changes with the calendar: a day tile closes with its pick, and from the Day 25 post (about 7 PM on
 * Dec 24) `giveawaysOver` swaps the whole day picker for the next-year form. A test that renders it on the real clock
 * therefore passes for weeks and goes red on a date. Call this once at the top level of such a file; a test about
 * another date sets its own time inside the test. src/test/sponsorTestsSetTheDate.test.ts requires it.
 */
export function freezeSponsorSeason(): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(SPONSOR_SEASON_NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}
