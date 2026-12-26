/**
 * Declutter open findings 12-12, packet F (R14-R17): the copy and small UI fixes.
 *  - FTU-1307: the Wanted form's privacy line names the photos and the public profile.
 *  - FTU-1324: the free-listing note says the poster is still told when a free one matches.
 *  - FTU-1487: the sponsor page's About card is "Declutter", not "Shop & Declutter Local" (Shops isn't open).
 *  - FTU-1554: the /help search description names Declutter; the pre-JS /safety body has the ID line and the
 *    Declutter line; /fees has a Declutter line.
 *  - FTU-1259: the kept-work rows say what they hold (title and photos, item count).
 *  - FTU-1597: a closed Shops sub-page's back arrow goes Home, not to another Coming soon.
 *  - V-225: "Wanted near you" says where the miles count from (DeclutterMilesFrom, as Browse and Free).
 *  - FTU-1064: "How buying works" (/help#faq-declutter) in the offer box and the checkout note.
 *
 * @mutate src/lib/i18n/enDeclSell.ts | your top price and any photos you add. What you want and your top price also show on your public profile. Never your address. | your max price, never your address.
 * @mutate src/lib/i18n/enDeclSell.ts | Giving one away free? Tell them, and they can ask for it on your listing. | Free listings can't answer a Wanted post, because there's no price to offer.
 * @mutate src/content/sponsorPage.ts | title: "Declutter", body | title: "Shop & Declutter Local", body
 * @mutate src/lib/publicPageMeta.mjs | "Answers for hiring local help, doing jobs, buying and selling on Declutter, payments, safety and your account." | "Answers, guides, and support for everyone here — posting jobs, doing jobs, payments, safety, and account settings."
 * @mutate src/lib/seoBodies.mjs | intro: "Stripe holds your money | intro: "Every member who hires or does jobs is ID checked once, before they first send an offer or get hired. Stripe holds your money
 * @mutate src/components/declutter/DeclutterSellChooser.tsx |   const title = k?.oneTitle \|\| t("dsc.kept.untitled"); |   const title = t("dsc.kept.untitled");
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | title={t("dsc.one")} line={oneLine} /> | title={t("dsc.one")} line={t("dsc.kept.oneLine")} />
 * @mutate src/components/shops/shopsUi.tsx |   return backTo === "/shops" ? "/home" : backTo; |   return backTo;
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | data-buying-how="" | data-buying-gone=""
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | data-buying-how="" | data-buying-gone=""
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx | {where} | {null}
 * @mutate src/components/declutter/DeclutterWantedViews.tsx | where={<DeclutterMilesFrom | where={null && <DeclutterMilesFrom
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { sponsorPage } from "@/content/sponsorPage";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { infoPageBody } from "@/lib/seoBodies.mjs";
import { keptBunchLine, keptOneLine } from "@/components/declutter/DeclutterSellChooser";
import { closedBackTo } from "@/components/shops/shopsUi";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("Declutter open findings 12-12 packet F", () => {
  it("FTU-1307: the Wanted privacy line names the photos and the public profile", () => {
    expect(enDeclSell["dsl.w.sellersSee"]).toMatch(/photos you add/);
    expect(enDeclSell["dsl.w.sellersSee"]).toMatch(/public profile/);
    expect(esDeclSell["dsl.w.sellersSee"]).toMatch(/perfil público/);
  });

  it("FTU-1324 / DEC-430: the free-listing note says how a free one answers (the seller tells them)", () => {
    expect(enDeclSell["dsl.wr.freeNote"]).toMatch(/Tell them, and they can ask for it/);
    expect(esDeclSell["dsl.wr.freeNote"]).toMatch(/Avísele/);
  });

  it("FTU-1487: the sponsor page's About card calls it Declutter", () => {
    const text = JSON.stringify(sponsorPage);
    expect(text).not.toContain("Shop & Declutter");
    expect(text).toContain('"title":"Declutter","body":"Buy and sell used things with Louisiana neighbors."');
  });

  it("FTU-1554: /help's description names Declutter; /safety and /fees bodies carry the ID and Declutter lines", () => {
    const help = (PUBLIC_PAGE_META as Record<string, { description: string; ogDescription: string }>)["/help"];
    expect(help.description).toMatch(/Declutter/);
    expect(help.ogDescription).toMatch(/Declutter/);
    const safety = infoPageBody("/safety");
    // SEO-02 (audit 12-25): this text cannot read the identity_check switch, which has been off for everyone since Dec 9,
    // so it makes no ID claim; the page adds its line only while the switch is on (Safety.tsx).
    expect(safety).not.toMatch(/\bID\b|[Ii]dentity/);
    expect(safety).toMatch(/On Declutter/);
    expect(infoPageBody("/fees")).toMatch(/On Declutter/);
  });

  it("FTU-1259: the kept rows name the item and its photos, and the bunch's item count", () => {
    expect(keptOneLine({ bunch: false, moving: false, one: true, oneTitle: "Oak dresser", onePhotos: 3 })).toBe("Oak dresser, 3 photos");
    expect(keptOneLine({ bunch: false, moving: false, one: true, oneTitle: "", onePhotos: 1 })).toBe("Untitled, 1 photo");
    expect(keptBunchLine({ bunch: true, moving: false, one: false, bunchItems: 4 })).toBe("4 items from last time");
    expect(keptBunchLine({ bunch: true, moving: true, one: false, bunchItems: 2 })).toBe("Your moving sale, 2 items");
    const chooser = code("src/components/declutter/DeclutterSellChooser.tsx");
    expect(chooser).toContain('title={t("dsc.one")} line={oneLine} />');
    expect(code("src/lib/declutter/bunchSaved.ts")).toMatch(/oneTitle: oneKept \? \(one\?\.form\?\.title/);
  });

  it("FTU-1597: a closed Shops sub-page goes back Home", () => {
    expect(closedBackTo("/shops")).toBe("/home");
    expect(closedBackTo("/jobs")).toBe("/jobs");
    expect(code("src/components/shops/shopsUi.tsx")).toContain("backTo={closedBackTo(backTo)}");
  });

  it("FTU-1064: How buying works sits in the offer box and the checkout note", () => {
    for (const f of ["src/components/declutter/DeclutterOfferPanel.tsx", "src/components/declutter/DeclutterPayForSeller.tsx"]) {
      expect(code(f)).toMatch(/<Link to="\/help#faq-declutter" data-buying-how=""[^>]*>\{t\("(dbuy|offer)\.howBuying"\)\}<\/Link>/);
    }
    const files = ["src/components/declutter/DeclutterOfferPanel.tsx", "src/components/declutter/DeclutterPayForSeller.tsx"].filter((f) => code(f).includes("data-buying-how"));
    expect(files.length).toBeGreaterThan(1);
  });

  it("V-225: Wanted near you says where it counts from", () => {
    const replies = code("src/components/declutter/DeclutterWantedReplies.tsx");
    const head = replies.indexOf('{tr("dsl.wh.near")}</h2>');
    expect(head).toBeGreaterThan(0);
    expect(replies.slice(head, head + 80)).toMatch(/\{where\}/);
    expect(code("src/components/declutter/DeclutterWantedViews.tsx")).toMatch(/where=\{<DeclutterMilesFrom ask=\{\{ origin, askDevice, asked, asking, canAskAgain, deviceNote, zip \}\} \/>\}/);
  });
});
