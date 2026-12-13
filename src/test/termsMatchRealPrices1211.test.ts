/**
 * OWN-10 Terms (owner 2026-12-11 5:20 PM, "Fix them to match"; 5:25 PM on the bunch tick): the Terms, Help and the
 * Spanish summary say the prices and rules the app really runs.
 *   - Declutter buyer's fee: 5% of the item price and of any shipping (or seller delivery), plus 70 cents.
 *   - Shipping: to an address anywhere in the US, never "a Louisiana address".
 *   - Helpr delivery: one flat price at any distance (pinned against the SQL in termsDeclutterSection.test.ts).
 *   - Listing an item: listing is the confirmation; selling your own things, not a regular business; a big
 *     clear-out is fine. No "don't sell things often".
 *   - No Terms or Help line promises an instant payout (payouts go to the bank only).
 *
 * @mutate src/pages/info/declutterShippingCopy.ts | shipped to an address anywhere in the US when the seller | shipped to a Louisiana address when the seller
 * @mutate src/pages/info/declutterShippingCopy.ts | "Shipping is for small items, to an address anywhere in the US (any of the 50 states or DC). | "Shipping is for small items, to a Louisiana address.
 * @mutate src/pages/info/legal/TermsSection.tsx | Clearing out a lot at once, like for a move or a big clean-out, is fine. | You don’t sell things often.
 * @mutate src/pages/info/helpCenter/helpCenterContentEs.ts | del precio del artículo y de cualquier envío o cargo de entrega del vendedor, más | del precio del artículo más
 * @mutate src/pages/info/legal/TermsSummaryEs.tsx | del precio del artículo y de cualquier envío o cargo de entrega del vendedor, más | del precio del artículo más
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { TERMS_SHIPPING_GET_ITEM, TERMS_SHIPPING_PARAGRAPHS, HELP_SHIPPING_GET_ITEM } from "@/pages/info/declutterShippingCopy";
import { DECLUTTER_BUYER_FEE_WORDS } from "@/lib/declutter/money";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";

const REPO = resolve(__dirname, "..", "..");
const code = (rel: string) => blankComments(readFileSync(join(REPO, rel), "utf8"));
const terms = code("src/pages/info/legal/TermsSection.tsx");

describe("the Terms match the real prices (owner 2026-12-11)", () => {
  it("the buyer's fee words cover the shipping", () => {
    expect(DECLUTTER_BUYER_FEE_WORDS).toBe("5% of the item price and of any shipping or seller delivery charge, plus 70 cents");
    expect(terms).toContain("the item price plus a service fee of {DECLUTTER_BUYER_FEE_WORDS}, once per checkout");
  });

  it("shipping goes anywhere in the US, in the Terms and in Help", () => {
    const all = [TERMS_SHIPPING_GET_ITEM, ...TERMS_SHIPPING_PARAGRAPHS, HELP_SHIPPING_GET_ITEM];
    expect(all.length).toBeGreaterThan(4);
    for (const line of all) expect(line).not.toMatch(/Louisiana address/);
    expect(TERMS_SHIPPING_GET_ITEM).toBe("Small items can also be shipped to an address anywhere in the US when the seller turns shipping on; the Shipping rules are below.");
    expect(TERMS_SHIPPING_PARAGRAPHS[0]).toMatch(/^Shipping is for small items, to an address anywhere in the US \(any of the 50 states or DC\)\./);
  });

  it("listing an item: listing confirms it, own things not a business, a big clear-out is fine", () => {
    expect(terms).toContain(
      "<strong className=\"text-foreground\">Only your own personal things.</strong> By listing, you confirm that you’re selling your own personal or household things and that you’re not running a regular business selling items like them. Clearing out a lot at once, like for a move or a big clean-out, is fine. You also agree to keep each item until you hand it over. Listing the item is your confirmation, and we keep a record of it for each listing.",
    );
    expect(terms).not.toMatch(/don’t sell things often/);
  });

  it("the Spanish fee words say the same", () => {
    for (const rel of ["src/pages/info/helpCenter/helpCenterContentEs.ts", "src/pages/info/legal/TermsSummaryEs.tsx"]) {
      expect(code(rel)).toContain("% del precio del artículo y de cualquier envío o cargo de entrega del vendedor, más ${");
    }
  });

  it("no Terms or Help answer promises an instant payout, and none uses an em dash in these lines", () => {
    const help = FAQ_SECTIONS.flatMap((s) => s.items.map((i) => i.a)).join(" ");
    expect(help.length).toBeGreaterThan(1000);
    expect(help).not.toMatch(/instant (payout|cash)/i);
    expect(terms).not.toMatch(/instant (payout|cash)/i);
    for (const line of [TERMS_SHIPPING_GET_ITEM, TERMS_SHIPPING_PARAGRAPHS[0], DECLUTTER_BUYER_FEE_WORDS]) expect(line).not.toContain("—");
  });
});
