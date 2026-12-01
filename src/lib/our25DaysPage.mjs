/**
 * Our own 25 Days page, where a 25 Days sponsor with no site or page of its own points (its catalog href).
 * Owner 2026-11-24: the website does not link to /25days (Facebook only), so anything that draws a pick (the guide row,
 * the server HTML in seoBodies.mjs, My Wish List and a shared list) shows that row with no link (walk 12-1 #170).
 * Plain dependency-free ESM so seoBodies.mjs (api/share.ts, no Vite) can import it. Types: our25DaysPage.d.mts.
 */
export const OUR_25_DAYS_PAGE = /^https:\/\/www\.louisianahelpr\.com\/25days(?:[/?#]|$)/;

/** True when this href is our own /25days page (a row that must not be a link). */
export const isOur25DaysPage = (href) => OUR_25_DAYS_PAGE.test(String(href ?? ""));
