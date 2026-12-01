/**
 * The 12-01 guide price + stock sweep, for the older guide tests: a pick the sweep re-priced, swapped to its in-stock
 * size, or hid until it is back (scripts/giftGuidePrices1201.mjs, scripts/giftGuideSoldOut1201.mjs) is checked by the
 * sweep's own guard (src/test/giftGuideSoldOut1201.test.ts), so an older test that pins its earlier price, link or
 * presence skips it with `sweptBy1201(href)`. Every other pick keeps every earlier check.
 */
import { SWAPS_1201, price1201 } from "../../../scripts/giftGuidePrices1201.mjs";
import { soldOut1201 } from "../../../scripts/giftGuideSoldOut1201.mjs";

/** The tagged Amazon link of an ASIN, the form every Amazon pick carries. */
const amazonLink = (asin: string) => `https://www.amazon.com/dp/${asin}?tag=louisianahelpr-20`;

/** Whether the 12-01 sweep re-priced, swapped or hid this exact link. */
const sweptBy1201 = (href: string) => soldOut1201(href) || price1201(href) !== undefined || Object.prototype.hasOwnProperty.call(SWAPS_1201, href);

/** Whether the 12-01 sweep re-priced, swapped or hid the tagged Amazon link of this ASIN. */
export const asinSwept1201 = (asin: string) => sweptBy1201(amazonLink(asin));

/** The price a live pick at this link shows from the 12-01 sweep: its re-read price, or its swap target's price. */
export const shown1201 = (href: string): number | undefined =>
  price1201(href) ?? Object.values(SWAPS_1201).find((w) => w.href === href)?.price;
