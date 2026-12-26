/**
 * Whether the Holiday gift guides promo (GiftGuidesPromo.tsx) shows at all: not once closed on this device, and not
 * after Dec 25. Its own tiny module so Home can ask it at first paint and hold the strip's slot while the promo's
 * own chunk loads (owner 11-21: the strip sits at the top of Home, so its late arrival must move nothing).
 * Guard: src/test/giftGuidesPromo.test.tsx.
 */
export const GIFT_PROMO_KEY = "lh-gift-guides-promo-closed";
/** The last day the banner shows (YYYY-MM-DD, local). */
const GIFT_PROMO_LAST_DAY = "2026-12-25";

const todayIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function giftPromoClosedBefore(): boolean {
  try {
    return window.localStorage.getItem(GIFT_PROMO_KEY) === "1";
  } catch {
    return false; // storage blocked (private window): the banner shows; closing still hides it for this visit
  }
}

/** Past the last day: the promo draws nothing. */
export function giftPromoOver(now: Date): boolean {
  return todayIso(now) > GIFT_PROMO_LAST_DAY;
}

export function giftPromoShows(now = new Date()): boolean {
  return !giftPromoClosedBefore() && !giftPromoOver(now);
}

/**
 * FTU-0083 (fix queue 1203): most members who joined in December came from the 25 Days giveaway, and Home's top slot
 * said nothing about it. From Dec 1 to Dec 25, a member who joined in that window sees a "25 Days of Louisiana
 * Giveaways" strip in the same slot (the gift guides strip right after it). Website only: the iOS app waits for the
 * owner's OK (Apple 5.3.2). Closed once, it stays closed on this device. NEW-01 (audit 12-25): every 25 Days strip and
 * link ends with the giveaway itself, 7 PM on Dec 25 (giveawayOver), not at midnight.
 */
export const GIVEAWAY_PROMO_KEY = "lh-25days-promo-closed";
const GIVEAWAY_FIRST_DAY = "2026-12-01";
/** 7 PM on Dec 25 in Louisiana: giveawayOver.mjs GIVEAWAY_OVER_UTC, written here because that module's chunk would join
 *  Home's first load (afterChristmas1226.test.tsx checks the two agree). */
const giveawayOver = (nowMs: number) => nowMs >= Date.UTC(2026, 11, 26, 1);

export function giveawayPromoClosedBefore(): boolean {
  try {
    return window.localStorage.getItem(GIVEAWAY_PROMO_KEY) === "1";
  } catch {
    return false; // storage blocked (private window): the strip shows; closing still hides it for this visit
  }
}

export function giveawayStripShows(joinedAt: string | null | undefined, native: boolean, now = new Date()): boolean {
  if (native || !joinedAt) return false;
  const joined = new Date(joinedAt);
  if (Number.isNaN(joined.getTime())) return false;
  const today = todayIso(now);
  if (today < GIVEAWAY_FIRST_DAY || giveawayOver(now.getTime())) return false;
  return todayIso(joined) >= GIVEAWAY_FIRST_DAY && !giveawayPromoClosedBefore();
}

/**
 * V-052 (fix queue 12-3 Q3-04): many visitors come from the 25 Days posts on Facebook, and the signed-out landing never
 * named the giveaway. From Dec 1 to Dec 25 the landing shows the same 25 Days strip under the hero (never above it:
 * the first screen is just the headline, subhead and search, owner 11-02). Web only (the native app never draws the
 * landing). Closed once, it stays closed on this device (the same key as Home's strip).
 */
export function giveawayLandingShows(now = new Date()): boolean {
  const today = todayIso(now);
  return today >= GIVEAWAY_FIRST_DAY && !giveawayOver(now.getTime()) && !giveawayPromoClosedBefore();
}

/**
 * V-052 (fix queue 12-3 Q3-04): a short "25 Days" link that can always be found, Dec 1 to Dec 25, website only (the iOS
 * app waits for the owner's OK, Apple 5.3.2). In the public top bar beside "Holiday gift guides", and on Home inside
 * the gift guides strip for every member who is not shown the 25 Days strip itself. Not tied to a closed strip: a
 * link in a bar is not a banner to dismiss.
 */
export function giveawayLinkShows(native: boolean, now = new Date()): boolean {
  return !native && todayIso(now) >= GIVEAWAY_FIRST_DAY && !giveawayOver(now.getTime());
}
