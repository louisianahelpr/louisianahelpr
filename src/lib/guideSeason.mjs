/**
 * When the gift guides stop being HOLIDAY gift guides (PUB-11, audit 12-27: on January 2 they still offered "faster
 * holiday delivery", "holiday jobs" and "Holiday Deals" under a greeting that already said "Good gifts, any day"). The
 * greeting, the page name in the menus, the deals name, the Prime line and the heads all read these two days, so they
 * change together, at midnight in Louisiana, with no deploy. For a new season, move both days.
 *
 * No imports: the site header, the footer and Home read it on their first load, and api/share.ts reads it as plain ESM.
 * Tests on the real clock always read "in season" (src/test/setup.ts); one that sets the clock gets the real answer.
 * Types: guideSeason.d.mts. Guard: src/test/audit1227/pubSeason.test.tsx.
 */
export const GUIDE_SEASON_LAST_DAY = "2026-12-31";
/** The Holiday Hub's own last day (holidayHub.mjs HOLIDAY_HUB_LAST_DAY): after it the page only says goodbye. */
export const HUB_LINK_LAST_DAY = "2027-01-06";

const louisianaDay = (now) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now);

export const guideSeasonOver = (now = new Date()) => louisianaDay(now) > GUIDE_SEASON_LAST_DAY;
export const hubLinkOver = (now = new Date()) => louisianaDay(now) > HUB_LINK_LAST_DAY;

/** The deals page's name ("Holiday Deals" at /gift-guides/cyber-monday) on `now`: plain "Deals" once the season is over. */
export const dealsPageName = (title, now = new Date()) => (title === "Holiday Deals" && guideSeasonOver(now) ? "Deals" : title);
