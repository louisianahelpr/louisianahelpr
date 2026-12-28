/**
 * Fix queue 12-03, packet Q5-14 (Declutter: Buy now, cart and checkout). One test per finding, named by its id.
 *
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |     : offered.length === 0 ? t("dbuy.co.waitNoWay") // DEC-144 |
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx |   void qc.invalidateQueries({ queryKey: ["gift-cards-received"] }); |
 * @mutate src/components/declutter/DeclutterTradeViews.tsx | max-lg:border-0 max-lg:!shadow-none max-lg:bg-transparent max-lg:p-0 |
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | soonestUsableGift(gifts, giftRefused, payCents)?.id | undefined
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |               navigate(`/declutter?view=cart&paid=1 | 
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | data-ways-loading="" | 
 * @mutate supabase/functions/declutter-checkout/index.ts | (linesChanged \|\| open.handover !== handover | (open.handover !== handover
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx | if (holding && gifts.length === 0) | if (false && gifts.length === 0)
 * @mutate src/components/declutter/DeclutterTradeViews.tsx | i > 0 ? " max-lg:border-t | i > 99 ? " max-lg:border-t
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "../helpers/blankNonCode";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";

const view = [readFileSync("src/components/declutter/DeclutterTradeViews.tsx", "utf8"), readFileSync("src/components/declutter/DeclutterPayForSeller.tsx", "utf8")].join("\n");
const viewCode = blankComments(view);
const giftPicker = blankComments(readFileSync("src/components/declutter/DeclutterGiftPicker.tsx", "utf8"));
const edge = blankComments(readFileSync("supabase/functions/declutter-checkout/index.ts", "utf8"));

describe("Q5-14", () => {
  it("DEC-144: Pay names why it waits when no way works or the gift leaves under $0.50 on the card", () => {
    const waits = viewCode.slice(viewCode.indexOf("const payWaitsOn"), viewCode.indexOf("useOwnBottomBar(!payWaitsOn)"));
    expect(waits).toContain("offered.length === 0");
    expect(waits).toContain("split?.cardPartTooSmall");
    expect(enDeclBuy["dbuy.co.waitGiftSmall"]).toBe("Choose another gift card or Pay by card only to pay.");
    expect(enDeclBuy["dbuy.co.waitNoWay"]).toBe("Message the seller above to agree how you'll get it.");
    // payWaitsOn now reads split, so it must come after split is defined.
    expect(viewCode.indexOf("const split =")).toBeLessThan(viewCode.indexOf("const payWaitsOn"));
  });

  it("DEC-145: phone drops the outer checkout box and the indent; inner radii are not rounder than the card", () => {
    expect(view).not.toContain("rounded-[20px]");
    expect(view).toContain("max-lg:border-0 max-lg:!shadow-none max-lg:bg-transparent max-lg:p-0");
    expect(view).toContain('className="space-y-3 lg:pl-4" data-places-under');
  });

  it("DEC-147: a row holds the place of the ways still being read", () => {
    expect(view).toMatch(/meetupSpots\.isLoading \|\| \(sellerDeliveryOn && sdOffer\.isLoading\)/);
    expect(view).toContain('data-ways-loading=""');
    expect(view).toContain("h-[76px]");
  });

  it("DEC-154: a spent gift also refreshes Profile > Gift cards, everywhere the count is refreshed", () => {
    expect(viewCode).not.toContain('invalidateQueries({ queryKey: ["gift-card-count"] });\n            if');
    expect(giftPicker).toContain('queryKey: ["gift-cards-received"]');
    expect((viewCode.match(/invalidateGiftBalances\(qc\)/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("FTU-0789 FTU-0797: the soonest-expiring usable gift is applied until the buyer picks card only, and a full gift payment opens What next", () => {
    expect(viewCode).toContain("soonestUsableGift(gifts, giftRefused, payCents)?.id");
    expect(giftPicker).toContain("new Date(g.expiresAt).getTime()");
    expect(viewCode).toContain("navigate(`/declutter?view=cart&paid=1");
    expect(viewCode).toContain("&order=");
  });

  it("DEC-141: a changed set of cart lines closes the open page before the order is replaced", () => {
    expect(edge).toContain("async function linesChangedSinceOrder(");
    expect(edge).toContain("(linesChanged || open.handover !== handover");
    expect(edge).toMatch(/\.eq\("order_id", orderId\)\.eq\("status", "in_cart"\)/);
    expect(edge.indexOf("linesChanged = changed")).toBeLessThan(edge.indexOf("const feeChanged"));
  });

  it("DEC-147: a pulse block holds the gift picker's place while the spendable read is pending and a gift is cached", () => {
    expect(giftPicker).toMatch(/if \(holding && gifts\.length === 0\) return <div className="h-\[88px\] animate-pulse rounded-2xl[^"]*"[^>]*aria-hidden="true"/);
    expect(viewCode).toContain('holding={!spendable.settled && qc.getQueriesData<unknown>({ queryKey: ["gift-cards-received"');
  });

  it("DEC-145: on a phone, checkouts after the first get a top rule so two sellers do not run together", () => {
    expect(viewCode).toContain('i > 0 ? " max-lg:border-t max-lg:border-border max-lg:pt-4" : ""');
  });
});
