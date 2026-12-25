/**
 * Shops pauses a member at this many active strikes (shop_active_strike_count(...) < 3 in every Shops gate).
 * Alone here because the Terms print it: strikes.ts brings the Shops order words with it, and the Terms ride with the
 * code every signed-in page loads. Guard: src/test/legalPagesStayLight.test.ts.
 */
export const SHOP_STRIKE_LIMIT = 3;
