/**
 * The /hire town page's two trust lines, in ONE place (first-time audit 12-3). Read by HireTownPage (the app's page)
 * and seoBodies.hireBody (the pre-JS page Google and slow phones get), so the words don't change once the app loads
 * (FTU-0050). Plain ESM: api/share.ts imports seoBodies with no Vite. Types: townPageWords.d.mts.
 * Guard: src/test/fixQueue1203/q4-05.test.tsx.
 */

/** FTU-0050: posting is free, and the total is shown before paying (members see no fee words: membersSeeNoFeeWords). */
export const TOWN_FREE_LINE = "Posting is free and you set the price. You see the full total before you pay.";

/** V-153 (first-time audit 12-03): the free line links the Fees page, in both renders. */
export const TOWN_FEES_LINK = "See fees";

/** V-157: who holds the money ("Stripe, our payment company", Payment methods) and that a person answers. */
export const TOWN_TRUST_LINE =
  "Payments go through Stripe, our payment company, and the Helpr is paid only after you approve the work. A real person answers if something goes wrong.";
