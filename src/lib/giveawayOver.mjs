/**
 * The one answer to "is the 25 Days giveaway over?" for code that cannot carry the sponsor page's words or the sign-up
 * module: Home's promo gate, the pages' heads and api/share.ts (plain ESM, no TypeScript step). The last day's entries
 * close at 7 PM Louisiana time on December 25, 2026 (01:00 UTC on the 26th): the same moment as giveawayDayClosesUtc(25)
 * in supabase/functions/_shared/giveawayClock.ts, which src/test/afterChristmas1226.test.tsx compares.
 */
export const GIVEAWAY_OVER_UTC = Date.UTC(2026, 11, 26, 1);

export const giveawayOver = (nowMs = Date.now()) => nowMs >= GIVEAWAY_OVER_UTC;
