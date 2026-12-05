/**
 * FTU-0064 (audit 12-3): the site footer's "25 Days of Giveaways" link shows until midnight after December 25, 2026,
 * Louisiana time (06:00 UTC December 26). One value for the app's Footer and the /browse shell's drawn copy of it
 * (src/lib/browseShellCards.mjs), so the two never disagree. Plain dependency-free ESM, like browseShellCards.mjs.
 */
export const GIVEAWAY_LINK_UNTIL = Date.UTC(2026, 11, 26, 6);

/** True while the footer's link to /25days shows. */
export function giveawayLinkShows(now = Date.now()) {
  return now < GIVEAWAY_LINK_UNTIL;
}
