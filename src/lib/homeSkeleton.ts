/**
 * Design audit r2 #44: Home's skeleton did not match the loaded layout, so the page jumped when the first card came in.
 * The loaded Needs-you card measured about 176px tall on a phone (the audit's live walk, 11-17); both of Home's loading
 * frames (the route skeleton, which index.html's #lh-home-shell copies, and HomeDashboard's in-page top card) reserve
 * that height. A tiny module of its own so Home's chunk does not pull in the route skeleton.
 */
export const HOME_NEEDS_YOU_MIN_PX = 176;

/**
 * FTU-0092: the localStorage key for "Home last settled on Get started on this device" (reservedHeight.ts writes it,
 * homeWelcome.ts reads it for the route skeleton). A constant here, so neither module imports the other.
 */
export const HOME_WELCOME_KEY = "lh:home-welcome";
