/**
 * What the server said of each "any day this week" offer to this member: the day a yes books, and whether they already
 * have a job at that time (review N2, N7). Its own small module, so sign-out clears it without loading src/lib/offerDay.ts
 * on every first screen.
 */
export const said = new Map<string, { day: string; clash: boolean }>();

/** Sign-out (authSignOut): the last member's days, and which of them clash with their jobs, are not the next one's. */
export function forgetOfferDays(): void {
  said.clear();
}
