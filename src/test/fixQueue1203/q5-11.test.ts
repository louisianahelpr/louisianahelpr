/**
 * Fix queue 1203, Q5-11: Declutter offers, counter-offers, bundles and trades.
 * DEC-109 DEC-110 FTU-0790 DEC-111 DEC-100 DEC-112 DEC-117 FTU-0786 FTU-0799 FTU-1073 FTU-1209.
 * Not fixed here (see the commit): DEC-104, DEC-108, DEC-114, FTU-1297.
 */
// @mutate src/components/declutter/DeclutterGuest.tsx | data-guest-offer="" | data-guest-offerX=""
// @mutate src/components/declutter/DeclutterTradeOffers.tsx | onClick={() => setAsking("withdraw")} | onClick={() => act.mutate("withdraw")}
// @mutate src/components/declutter/DeclutterBuyingViews.tsx | bundleAsks === 0 && ( | true && (
// @mutate src/lib/declutter/sellerErrors.ts | item_not_available: "dsl.err.itemNotAvailable" | item_not_available: "dsl.err.zzz"
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enGuest } from "@/lib/i18n/enGuest";
import { sellerErrorMessage } from "@/lib/declutter/sellerErrors";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8")).replace(/\s+/g, " ");
const C = "src/components/declutter/";

describe("Q5-11", () => {
  it("DEC-109: guest Make offer returns from sign-up with ?do=offer, and the item page opens the offer box once", () => {
    const guest = src(`${C}DeclutterGuest.tsx`);
    expect(guest).toContain("do=offer");
    expect(guest).toMatch(/<Link to=\{signupOffer\} data-guest-offer=""/);
    expect(guest).toMatch(/<Link to=\{signup\} data-guest-buy=""/);
    const view = src(`${C}DeclutterItemView.tsx`);
    expect(view).toContain('params.get("do") === "offer"');
    expect(view).toContain("setOfferAsk((n) => n + 1)");
    expect(view).toContain('next.delete("do")');
    expect(view).toContain("{ replace: true }");
  });

  it("DEC-110 / FTU-0790: a trade offer and a bundle request ask before they are taken back", () => {
    const trade = src(`${C}DeclutterTradeOffers.tsx`);
    expect(trade).toContain('onClick={() => setAsking("withdraw")}');
    expect(trade).not.toContain('onClick={() => act.mutate("withdraw")}>');
    expect(trade).toContain('testId="withdraw-trade"');
    const bundle = src(`${C}DeclutterBundleRequests.tsx`);
    expect(bundle).toContain("onClick={() => setAskingBack(true)}");
    expect(bundle).toContain('testId="bundle-take-back-confirm"');
    for (const [en, es] of [[enDeclSell, esDeclSell], [enDeclOffers, esDeclOffers]] as const) {
      const keys = Object.keys(en).filter((k) => /(?:takeBackQ|takeBackBody|\.keepIt$)/.test(k));
      expect(keys.length).toBeGreaterThanOrEqual(3);
      for (const k of keys) expect((es as Record<string, string>)[k]).toBeTruthy();
    }
  });

  it("DEC-111: 'Nothing bought yet' waits for the buyer's bundle requests", () => {
    const v = src(`${C}DeclutterBuyingViews.tsx`);
    expect(v).toContain("useBuyerBundleAskCount(user?.id ?? null)");
    expect(v).toContain("bundleAsks === 0 &&");
  });

  it("DEC-100: a seller is told seller-voiced words, never the buyer's", () => {
    const e = (m: string) => ({ message: m });
    expect(sellerErrorMessage(e("item_not_available"))).toBe("This item isn't for sale right now (held, paused or in review).");
    expect(sellerErrorMessage(e("card_required"))).toBe("The buyer has no card saved, so this can't go ahead yet.");
    expect(sellerErrorMessage(e("offered_item_not_available"))).toBe("The item they offered isn't available any more, so this trade can't go ahead.");
    expect(sellerErrorMessage(e("item_not_available"))).not.toContain("Someone else");
    expect(Object.keys(esDeclSell).filter((k) => k.startsWith("dsl.err.")).length).toBe(3);
    expect(src(`${C}DeclutterOffersSection.tsx`)).toContain('o.my_side === "seller" ? sellerErrorMessage(err)');
    expect(src(`${C}DeclutterTradeOffers.tsx`)).toContain('t.my_side === "seller" ? sellerErrorMessage(err)');
  });

  it("DEC-112: declutter_bundle_applies only answers for a seller with a bundle rule", () => {
    // DEC-080 restated it (the saver floor), rule join and grants kept.
    const sql = blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations/20261215200747_declutter_bundle_discount_follows_saver_floor.sql"), "utf8")).replace(/\s+/g, " ");
    expect(sql).toContain("JOIN public.declutter_bundle_rules r ON r.seller_id = i.seller_id");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.declutter_bundle_applies(uuid[]) TO authenticated, service_role;");
  });

  it("DEC-117 / FTU-0786 / FTU-0799 / FTU-1073 / FTU-1209: the words", () => {
    expect(enDeclutter["decl.ofa.allOn"]).toBe("Turn offers on for all");
    expect(enDeclutter["decl.ofa.allOff"]).toBe("Turn offers off for all");
    expect(esDeclutter["decl.ofa.allOn"]).toBe("Activar ofertas en todos");
    expect(esDeclutter["decl.ofa.allOff"]).toBe("Apagar ofertas en todos");
    expect(enDeclutter["decl.item.delivered"]).toBe("A local Helpr (a neighbor who does jobs on Louisiana Helpr) can deliver it, priced by size:");
    expect(esDeclutter["decl.item.delivered"]).toContain("Louisiana Helpr");
    expect(enDeclutter["decl.card.trades"]).toBe("Open to trades");
    expect(enGuest["g.trades"]).toBe("Swap one of your things for this, no money. Sign up and list an item to offer a trade.");
    expect(enDeclutter["decl.share.postPaid"]).not.toContain("Message me");
    expect(enDeclutter["decl.hv.settingsSub"]).toBe("Pickup addresses, safe meeting spots, meetup times, listing defaults (delivery, bundle discount) and notifications"); // FTUD-342: the page's own section names
    expect(esDeclutter["decl.hv.settingsSub"]).not.toContain("horarios de recogida");
    expect(esDeclutter["decl.hv.settingsSub"]).toContain("lugares de encuentro seguros"); // FTUD-342: as lp.ms.title
  });
});
