/**
 * PRICES NOT CONFIRMED (audit V-494, 2026-12-22: "$1 prices look like mistakes"). Each link below is a themed kids guide
 * item under $2 whose price was last read on 2026-11-24. The plain walmart.com pages could not be read again on 12-22 (the
 * store asks a robot check), and we never open our own affiliate links, so nothing says the clearance price still holds.
 *
 * The item stays in its guide; only its price is dropped: the page chunk (themeChunkPicks) leaves out `price` and
 * `priceAt`, so the pick sits in the guide's last section, "See price at store". The rows file keeps what the research
 * read. To show a price again, read it on the product's own page, put it in scripts/giftGuidePrices1201.mjs
 * or on the row, delete the line here, and regenerate the chunk. Items under $2 read again on 12-01 are not here.
 * Guard: src/test/giftGuidePriceUnconfirmed1222.test.ts.
 */
export const PRICE_UNCONFIRMED_1222 = new Set([
  "https://walmrt.us/4fq8fSw", // bluey: Bluey Scratch Art Activity Book with Stylus, $0.97 on 11-24
  "https://walmrt.us/49exio4", // bluey: Bluey Holiday Lip Balm, Sugar Cookie, $1 on 11-24
  "https://walmrt.us/3X6voTJ", // bluey: Bluey Christmas Jumbo Coloring Book, 64 Pages, $1 on 11-24
  "https://walmrt.us/4fQnILI", // bluey: Bluey Christmas Activity Play Pack with Mini Crayons, $1.48 on 11-24
  "https://walmrt.us/4eVOxOk", // bluey: Bluey Jumbo Coloring Book, 64 Pages, $1 on 12-01; walmart.com refused the read on 12-26 (audit 12-25), and it led the guide
  "https://walmrt.us/4kAE4vj", // marvel: Spider-Man Scratch Art Activity Book, $0.97 on 11-24
  "https://walmrt.us/4j9Up7J", // marvel: Spidey and His Amazing Friends Christmas Activity Play Pack, $1.48 on 11-24
]);

/** A builder row (before the price rank) without its price when nobody could confirm it, else the row itself. */
export function dropUnconfirmedPrice(row) {
  if (!PRICE_UNCONFIRMED_1222.has(row?.href)) return row;
  const { price: _price, priceAt: _priceAt, ...rest } = row;
  return rest;
}
