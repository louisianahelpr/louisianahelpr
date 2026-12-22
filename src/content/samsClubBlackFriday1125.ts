/**
 * The Sam's Club Black Friday deals guide (owner 2026-11-25 ~4:55 PM: "Can you make a gift guide with the Sam's Club
 * Black Friday deals"). Its items are a store deals guide's rows (scripts/gift-guide-themes/sams-club-black-friday.json,
 * imported by scripts/theme-guide-import.mjs; giftGuideLive.mjs DEAL_THEME_TITLES_1125). This file holds the words and
 * the one link the page adds on top of the items:
 *  - the "Join Sam's Club" card first, because the deals are for members only. Its link is our Later (Mavely) link to
 *    the Sam's Club join page (made in the owner's Later account 2026-11-25; Later pays $10.50 per Club and $21 per Plus
 *    membership, 14-day cookie, tracker commissions.js "Sam's Club (Rakuten)"). The prices are the ones the Sam's Club join
 *    page showed on 2026-11-25 (Club $60/year, Plus $120/year); no new-member discount was shown.
 *  - the card on the Black Friday page that opens this guide.
 * Guard: src/test/samsClubBlackFriday1125.test.tsx.
 */
import { inGuideLang } from "./giftGuidesLang";

export const SAMS_BF_SLUG = "sams-club-black-friday";

export const SAMS_MEMBERSHIP = {
  /** Later (Mavely) link to the Sam's Club join page, made 2026-11-25 in the owner's Later account. */
  href: "https://mavely.app.link/2ayTFz3Fm8b",
  /** Read on the Sam's Club join page, 2026-11-25. */
  clubPerYear: 60,
  plusPerYear: 120,
  checked: "2026-11-25",
} as const;

export type SamsWords = typeof SAMS_BF_WORDS_EN;
const SAMS_BF_WORDS_EN = {
  // Polish audit 1127 #92: the one line at the top of the guide (the membership prices and the sale's days, Sam's Club's
  // ad Nov 26-29; "Join" links). It was a 280px "Members only" card with the dates in a paragraph and a second olive pill.
  tip: `Sam's Club members only ($${SAMS_MEMBERSHIP.clubPerYear}/yr, Plus $${SAMS_MEMBERSHIP.plusPerYear}) · Sale Nov 26–29 ·`,
  joinShort: "Join",
  featureTitle: "Sam's Club Black Friday Deals",
} as const;
export const SAMS_BF_WORDS: SamsWords = inGuideLang(SAMS_BF_WORDS_EN, "sams");
