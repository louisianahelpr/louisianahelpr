/**
 * FTU Declutter 12-11, lane L5: offers, boosts and price-tool wording (EN + ES).
 *   FTUD-243  one word per idea: Expired / Taken back / saved (not "Ran out of time", "Withdrawn", "watch")
 *   FTUD-253  the price-drop banner says "Price may drop to ..." and invites a buyer to make an offer now
 *   FTUD-254  the offer and Wanted-answer daily limits are said before Send
 *   FTUD-255  "Auto-offer to people who save it · Off" (short "X · Off" shape; FTU-1195 keeps "savers" out of Manage)
 *   FTUD-257  "Most you'd pay"; cents are dropped quietly instead of refusing the post
 *   FTUD-276  one "Ways to lower prices" explainer in Manage listing
 *   FTUD-277  "Compared with the week before"; "turn off price drops"
 *   FTUD-337  the saver sheet says the buyer's figure includes the buyer's fee
 *   FTUD-338  "Sale on all your listings"
 *
 * @mutate src/components/declutter/DeclutterPriceDrop.tsx | {!mine && onMakeOffer && ( | {false && onMakeOffer && (
 * @mutate src/lib/declutter/wanted.ts | return cents === null ? null : Math.floor(cents / 100) * 100; | return cents;
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <LowerPriceWays />\n | \n
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | data-offer-daily-limit="">{t("vd2.offer.dailyLimit", { n: OFFERS_PER_ITEM_PER_DAY })} | data-offer-daily-limit="">
 * @mutate src/components/declutter/DeclutterWantedReplies.tsx | data-reply-daily-limit="">{t("dsl.wr.dailyLimit")} | data-reply-daily-limit="">
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { esOfferCards } from "@/lib/i18n/esOfferCards";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enItemPage } from "@/lib/i18n/enItemPage";
import { esItemPage } from "@/lib/i18n/esItemPage";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { __resetLangForTests } from "@/lib/i18n/language";
import { PriceDropBanner } from "@/components/declutter/DeclutterPriceDrop";
import { LowerPriceWays, LOWER_PRICE_WAYS } from "@/components/declutter/LowerPriceWays";
import { saverOfferPriceLine } from "@/components/declutter/SaverOffer";
import { wantedFormProblems, wantedMaxCents } from "@/lib/declutter/wanted";

afterEach(() => __resetLangForTests());

const src = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("FTUD-243 one word per idea", () => {
  it("an offer that timed out is Expired everywhere, a withdrawn one is Taken back, and watching is saving", () => {
    expect(enOfferCards["dof.st.expired"]).toBe("Expired");
    expect(enDeclSell["dsl.wv.expired"]).toBe("Expired");
    expect(enOfferCards["dof.st.withdrawn"]).toBe("Taken back");
    expect(enDeclSell["dsl.wv.withdrawn"]).toBe("Taken back");
    // An accepted offer nobody paid for is its own idea, so it gets its own words (not a second "Expired").
    expect(enOfferCards["dof.st.lapsed"]).toBe("Not paid in time");
    expect(esOfferCards["dof.st.expired"]).toBe(esDeclSell["dsl.wv.expired"]);
    expect(esOfferCards["dof.st.lapsed"]).not.toBe(esOfferCards["dof.st.expired"]);
    expect(enNotifPrefs["np.d.declutter_price_drops"]).toBe("An item you saved got cheaper or free.");
    expect(esNotifPrefs["np.d.declutter_price_drops"]).toMatch(/guardó/);
    expect(enDeclTop5["dt5.bulk.discountBody"]).toMatch(/people who saved them/);
    expect(esDeclTop5["dt5.bulk.discountBody"]).toMatch(/guardaron/);
  });
});

describe("FTUD-253 price-drop banner invites an offer", () => {
  const at = new Date("2026-12-12T01:00:00Z");
  it("a buyer reads 'Price may drop to' and gets an offer button", () => {
    const onMakeOffer = vi.fn();
    render(<PriceDropBanner lowestCents={2300} at={at} onMakeOffer={onMakeOffer} />);
    expect(screen.getByText(/^Price may drop to \$24\.85 /)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Or make an offer now" }));
    expect(onMakeOffer).toHaveBeenCalledTimes(1);
  });
  it("the seller and a buyer who can't offer get no button", () => {
    const { container, rerender } = render(<PriceDropBanner lowestCents={2300} at={at} mine onMakeOffer={() => {}} />);
    expect(container.querySelector("[data-price-drop-offer]")).toBeNull();
    rerender(<PriceDropBanner lowestCents={2300} at={at} />);
    expect(container.querySelector("[data-price-drop-offer]")).toBeNull();
  });
  it("Spanish has both lines and the item page passes the offer opener", () => {
    expect(esDeclPanels["dp.nextDrop"]).toMatch(/^El precio puede bajar a \{price\} \{when\}\.$/);
    expect(esDeclPanels["dp.orOffer"]).toBeTruthy();
    expect(enDeclPanels["dp.nextDrop"]).not.toMatch(/Next possible/);
    expect(src("src/components/declutter/DeclutterItemView.tsx")).toMatch(/<PriceDropBanner[^>]*onMakeOffer=/);
  });
});

describe("FTUD-254 limits said ahead of time", () => {
  it("the offer box and the Wanted answer sheet say the daily limit before Send", () => {
    // Merged with main's VD2 item 3 (12-12): one daily-limit line, main's (the number from OFFERS_PER_ITEM_PER_DAY, its
    // words in the item page's strings so the cold item page loads no extra string file, Q178).
    expect(enItemPage["vd2.offer.dailyLimit"].replace("{n}", "3")).toBe("You can make 3 offers a day on this item.");
    expect(esItemPage["vd2.offer.dailyLimit"].replace("{n}", "3")).toMatch(/3 ofertas/);
    expect(enDeclSell["dsl.wr.dailyLimit"]).toBe("You can send offers on up to 10 Wanted posts a day.");
    expect(esDeclSell["dsl.wr.dailyLimit"]).toMatch(/10/);
    expect(src("src/components/declutter/DeclutterOfferPanel.tsx")).toContain('{t("vd2.offer.dailyLimit", { n: OFFERS_PER_ITEM_PER_DAY })}');
    expect(src("src/components/declutter/DeclutterWantedReplies.tsx")).toContain('{t("dsl.wr.dailyLimit")}');
  });
});

describe("FTUD-255 / 277 / 338 seller tool wording", () => {
  it("short labels in the seller's own voice", () => {
    expect(enDeclTop5["dt5.ao.off"]).toBe("Auto-offer to people who save it · Off");
    expect(enDeclTop5["dt5.ao.on"]).toBe("Auto-offer to people who save it · {pct}% off");
    expect(esDeclTop5["dt5.ao.off"]).toMatch(/ · Apagada$/);
    for (const k of LOWER_PRICE_WAYS) expect(enDeclTop5[k]).not.toMatch(/savers/);
    expect(enDeclTop5["dt5.home.window"]).toBe("Compared with the week before.");
    expect(esDeclTop5["dt5.home.window"]).toBe("Comparado con la semana anterior.");
    expect(enListingParts["lp.m.linePaid"]).toMatch(/turn off price drops/);
    expect(esListingParts["lp.m.linePaid"]).toMatch(/apague las bajadas/);
    expect(enDeclTop5["dt5.sale.title"]).toBe("Sale on all your listings");
    expect(esDeclTop5["dt5.sale.title"]).toBe("Rebaja en todos sus anuncios");
  });
});

describe("FTUD-257 most you'd pay", () => {
  it("short label, and cents round down quietly instead of refusing", () => {
    expect(enDeclSell["dsl.w.most"]).toBe("Most you'd pay (up to $1,000)");
    expect(esDeclSell["dsl.w.most"]).not.toMatch(/enteros/);
    expect(wantedMaxCents("29.99")).toBe(2900);
    expect(wantedMaxCents("$30")).toBe(3000);
    expect(wantedMaxCents("abc")).toBeNull();
    const form = { what: "kids bike", category: "toys", maxPrice: "29.99", radius: 25 } as Parameters<typeof wantedFormProblems>[0];
    expect(wantedFormProblems(form).maxPrice).toBeUndefined();
    expect(wantedFormProblems({ ...form, maxPrice: "0.50" }).maxPrice).toBeTruthy();
  });
});

describe("FTUD-276 one Ways to lower prices explainer", () => {
  it("opens to a line for every price tool, EN and ES", () => {
    render(<ul><LowerPriceWays /></ul>);
    const row = screen.getByRole("button", { name: /Ways to lower prices/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(LOWER_PRICE_WAYS.length);
    for (const k of LOWER_PRICE_WAYS) {
      expect(screen.getByText(enDeclTop5[k])).toBeTruthy();
      expect(esDeclTop5[k]).toBeTruthy();
    }
    expect(LOWER_PRICE_WAYS.length).toBeGreaterThan(5);
  });
  it("sits in Manage listing", () => {
    expect(src("src/components/declutter/DeclutterManageListing.tsx")).toContain("<LowerPriceWays />");
  });
});

describe("FTUD-337 saver sheet names the buyer's fee", () => {
  it("They see ... includes the buyer's fee", () => {
    expect(saverOfferPriceLine(3000, 10)).toMatch(/That includes the service fee\./);
    expect(esDeclTop5["dt5.so.theySee"]).toMatch(/cargo por servicio/);
  });
});

describe("no em dashes in the new copy", () => {
  it("none", () => {
    const keys = [...LOWER_PRICE_WAYS, "dt5.ways.title", "dt5.ways.body", "dt5.ao.off", "dt5.ao.on", "dt5.so.theySee"] as const;
    for (const k of keys) { expect(enDeclTop5[k]).not.toContain("—"); expect(esDeclTop5[k]).not.toContain("—"); }
  });
});
