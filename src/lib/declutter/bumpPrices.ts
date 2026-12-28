/**
 * What a Declutter bump costs, for every screen that says it: the bump row, Fees, Help and the Terms. The amount charged
 * is decided in SQL (declutter_bump_price_cents); src/test/bumpWordsMatchThePrice.test.tsx holds the two together. Its own
 * file, with no payment code, because Fees, Help and the Terms are open to guests.
 */
export type BumpDays = 1 | 7;
export const BUMP_CHOICES: ReadonlyArray<{ days: BumpDays; cents: number }> = [
  { days: 1, cents: 100 },
  { days: 7, cents: 500 },
];
const dollars = (days: BumpDays) => `$${BUMP_CHOICES.find((c) => c.days === days)!.cents / 100}`;
export const BUMP_PRICES = { day: dollars(1), week: dollars(7) };
/** "$1 for 1 day or $5 for 7 days" */
export const BUMP_PRICE_WORDS = `${BUMP_PRICES.day} for 1 day or ${BUMP_PRICES.week} for 7 days`;
export const BUMP_PRICE_WORDS_ES = `${BUMP_PRICES.day} por 1 día o ${BUMP_PRICES.week} por 7 días`;
