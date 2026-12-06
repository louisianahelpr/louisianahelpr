/**
 * When a live guide's prices need a refresh (scripts/gift-guide-price-age.mjs). A price shows for 30 days after its
 * check (src/content/pickPriceShown.mjs), so the sweep warns:
 * - once the NEWEST check is MAX_AGE_DAYS or more old (nothing new came in), or a pick has no price;
 * - FTU-0909 (audit 12-3): once the OLDEST check is OLDEST_MAX_DAYS or more old, so the picks checked first are
 *   re-read about 5 days before they drop to "Price coming soon" (a fresh newest check no longer hides them).
 */
export const MAX_AGE_DAYS = 2;
export const OLDEST_MAX_DAYS = 25;

const dayNumber = (ymd) => Date.parse(`${ymd}T12:00:00Z`) / 86400000;

/** @param {string[]} days sorted YYYY-MM-DD check days; @param {number} unpriced; @param {string} today YYYY-MM-DD */
export function priceAgeStatus(days, unpriced, today) {
  const newest = days.at(-1);
  const oldest = days[0];
  const age = newest ? dayNumber(today) - dayNumber(newest) : Infinity;
  const oldestAge = oldest ? dayNumber(today) - dayNumber(oldest) : Infinity;
  const bad = age >= MAX_AGE_DAYS || oldestAge >= OLDEST_MAX_DAYS || unpriced > 0;
  return { bad, newest, oldest, age, oldestAge };
}
