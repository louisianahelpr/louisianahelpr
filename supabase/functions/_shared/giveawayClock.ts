// The 25 Days giveaway's clock: its year, its first day and when each day's entries close. Its own module (land
// #5157, Q178) so the gift guides' 25 Days card (GiftGuideLanding.tsx giveawayDayLine) reads the close time without
// the whole sponsor sign-up module, which put sponsorSignup.ts (1.5 KB gz) on /gift-guides/:slug. sponsorSignup.ts
// re-exports all of it, so the sponsor page, sponsor-25days and their tests read the same values from there.

/** The first giveaway day (December 1); SPONSOR_LIMITS.firstDay. */
export const GIVEAWAY_FIRST_DAY = 1;

/** The giveaway year (December 1-25); src/content/sponsorPage.ts event.year must match (sponsor25days test). */
export const SPONSOR_EVENT_YEAR = 2026;

/**
 * FTU-1090 (audit 12-3): each day's entries close at 7:00 PM Louisiana time, and the next day's post goes up at about
 * 7:05 PM. Owner 12-2: Day 1 ran until the 8 PM post on Dec 1 that opened Day 2.
 */
const SPONSOR_DAY_CLOSES_AT_HOUR = 19;
const SPONSOR_FIRST_DAY_CLOSES_AT_HOUR = 20;

/**
 * When Day `day`'s entries close, in UTC ms. December is always Central Standard Time (UTC-6), so 7 PM on Dec N is
 * 01:00 UTC on Dec N+1. The 25 Days live line (src/lib/sponsor/dates.ts countdown) reads it.
 */
export function giveawayDayClosesUtc(day: number): number {
  const hour = day === GIVEAWAY_FIRST_DAY ? SPONSOR_FIRST_DAY_CLOSES_AT_HOUR : SPONSOR_DAY_CLOSES_AT_HOUR;
  return Date.UTC(SPONSOR_EVENT_YEAR, 11, day, hour + 6, 0, 0);
}
