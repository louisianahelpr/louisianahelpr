/**
 * Audit 12-16 (lane vis-05): first-time-user visual findings on You > Account and security, Help, the Work record and
 * the Shops pages. Each case reads the real source or dictionary the screen draws from.
 * @mutate src/components/shops/ShopView.tsx | s.follower_count > 0 ? | s.follower_count >= 0 ?
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { esShopOrders } from "@/lib/i18n/esShopOrders";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { SUPPORT_TOPICS } from "@/lib/supportTopics";
import {
  WORK_RECORD_FACT_ROW,
  WORK_RECORD_FACTS_GRID,
  WORK_RECORD_ID_NOT_YET,
  WORK_RECORD_NO_JOBS_YET,
} from "@/components/profile/WorkRecordReserve";

const code = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const NO_EM_DASH = /—/;

describe("V-409: Account and security subtitles are readable", () => {
  it.each([
    "src/components/profile/SecurityTab.tsx",
    "src/components/profile/PasswordResetCard.tsx",
    "src/components/profile/SignInMethodsCard.tsx",
    "src/components/profile/TwoFactorCard.tsx",
  ])("%s has no 11px prose line", (f) => {
    expect(code(f)).not.toMatch(/text-ds-11 font-sans|font-sans text-ds-11/);
  });
});

describe("V-417 / V-418: Help", () => {
  it("V-417: the tour row is not the Explore compass", () => {
    for (const f of ["src/components/profile/SupportInline.tsx", "src/components/help/HelpEntryPanel.tsx"]) {
      expect(code(f)).not.toMatch(/<Compass\b/);
      expect(code(f)).toMatch(/<PlayCircle\b/);
    }
  });
  it("V-418: the Talk to a real person placeholder fits a plain question", () => {
    const message = SUPPORT_TOPICS.find((t) => t.key === "message")!;
    expect(message.messagePlaceholder).toMatch(/question/);
    expect(enFrontDoor["fd.sup.messagePh"]).toMatch(/question/);
    expect(esFrontDoor["fd.sup.messagePh"]).toMatch(/pregunta/);
  });
});

describe("V-424 / V-427 / V-428: Work record", () => {
  const src = code("src/pages/profile/WorkRecord.tsx");
  it("V-424: unverified reads 'Not checked yet', on screen, in the reserve and in the PDF", () => {
    expect(WORK_RECORD_ID_NOT_YET).toBe("Not checked yet");
    expect(src).not.toMatch(/>Not verified</);
    expect(code("src/lib/workRecordDocument.ts")).not.toMatch(/"Not verified"/);
  });
  it("V-427: no lone dash for an Active period with no jobs", () => {
    expect(WORK_RECORD_NO_JOBS_YET).toBe("No jobs yet");
    expect(src).toContain(": workRecordNoJobsYet()");
    expect(code("src/components/profile/WorkRecordReserve.tsx")).toContain('[wordInLang("jt.record.activePeriod", "Active period"), workRecordNoJobsYet()]');
  });
  it("V-428: the facts stack as rows on a phone and are three columns from sm, sheet and reserve alike", () => {
    expect(WORK_RECORD_FACTS_GRID).toMatch(/^grid grid-cols-1 .*sm:grid-cols-3/);
    expect(WORK_RECORD_FACT_ROW).toMatch(/flex .*justify-between .*sm:block/);
    expect(src).not.toContain('className="grid grid-cols-3 gap-x-4 gap-y-3"');
    expect(code("src/components/profile/WorkRecordReserve.tsx")).toContain("<div className={WORK_RECORD_FACTS_GRID}>");
  });
});

describe("Shops pages", () => {
  it("V-443: the phone shop row is a card with a chevron, and the list has air under the title", () => {
    const card = code("src/components/shops/ShopBrowseCard.tsx");
    expect(card).toMatch(/rounded-2xl border border-border bg-card p-3 .*sm:border-0/);
    expect(card).toMatch(/<ChevronRight data-shop-row-chevron="" aria-hidden className="[^"]*sm:hidden"/);
    expect(code("src/components/shops/ShopsHomeView.tsx")).toContain("${SHOP_GRID} pt-2 sm:pt-0");
  });
  it("V-448: the send button says what it does, and a line under it says when the card is charged", () => {
    expect(enShopOrders["sho.sheet.send"]).toBe("Send order request");
    expect(esShopOrders["sho.sheet.send"]).not.toMatch(/Retener/);
    expect(enShopOrders["sho.sheet.chargedOnlyIf"]).toMatch(/only charged if the shop accepts/);
    expect(esShopOrders["sho.sheet.chargedOnlyIf"]).toBeTruthy();
    expect(code("src/components/shops/ShopOrderSheet.tsx")).toContain('data-testid="shop-order-charged-only-if"');
  });
  it("V-452: Your order is a section heading and the hold line is 14px dark text", () => {
    const sheet = code("src/components/shops/ShopOrderSheet.tsx");
    // The Shops train names the section-heading class once (SHEET_HEAD, also its card frame); the heading uses it.
    expect(sheet).toContain('const SHEET_HEAD = "font-sans text-base font-bold not-italic text-foreground";');
    expect(sheet).toContain('<h2 id={headId} className={SHEET_HEAD}>{tr("sho.sheet.yourOrder")}</h2>');
    expect(sheet).toContain('<p className="text-ds-14 text-foreground" data-testid="shop-order-hold-text">');
  });
  it("V-453: no '0 followers' and no bare 'Sells items.'", () => {
    const view = code("src/components/shops/ShopView.tsx");
    expect(view).toContain("s.follower_count > 0 ?");
    expect(view).not.toContain('t("shv.sells")');
    expect("shv.sells" in enShopOrders).toBe(false);
  });
  it("V-454: the closed pill is dark text and the order page says orders still go in", () => {
    const profile = code("src/components/shops/ShopProfile.tsx");
    expect(profile).toContain('"bg-muted text-foreground"');
    expect(profile).toContain('data-testid="shop-order-later"');
    expect(enShopsBrowse["shb.hours.orderLater"]).toMatch(/still order/);
    expect(esShopsBrowse["shb.hours.orderLater"]).toBeTruthy();
    expect(code("src/components/shops/ShopView.tsx")).toContain("orderLater={canOrder && s.offers_selling && !struck && orderableItems(ownItems.data, undefined).length > 0}"); // SSH-25: and something to order
  });
  it("V-455: the date field is the Pickup or Delivery day, and the note example is not a cake", () => {
    expect(enShopOrders["sho.sheet.pickupDay"]).toBe("Pickup day");
    expect(enShopOrders["sho.sheet.deliveryDay"]).toBe("Delivery day");
    expect(esShopOrders["sho.sheet.pickupDay"]).toBeTruthy();
    expect(enShopOrders["sho.sheet.notePh"]).not.toMatch(/cake/);
    expect(esShopOrders["sho.sheet.notePh"]).not.toMatch(/pastel/);
    expect("sho.sheet.readyDate" in enShopOrders).toBe(false);
  });
  it("V-456: the custom request counter says why contact details are left out", () => {
    expect(enShopsBrowse["shb.sp.cr.count"]).toMatch(/For your safety.*The shop messages you here\./);
    expect(esShopsBrowse["shb.sp.cr.count"]).toMatch(/Por su seguridad/);
  });
  it("V-457: parishes served are plain text, not chips", () => {
    for (const f of ["src/components/shops/ShopView.tsx", "src/components/shops/PublicShopView.tsx"]) {
      const s = code(f);
      expect(s).toContain('data-testid="shop-parishes-list"');
      expect(s).not.toMatch(/rounded-full border border-border bg-muted\/60 px-2\.5 py-1 text-ds-11/);
    }
  });
  it("V-460 / V-478: page empty states are a centred readable card; Browse shops is solid", () => {
    expect(code("src/components/shops/shopsUi.tsx")).toContain("mx-auto w-full max-w-xl rounded-[20px] border border-border bg-card p-5 text-ds-15");
    expect(code("src/components/shops/ShopDashboardView.tsx")).toContain('<ShopsNotice title={tr("shb.dash.welcomeTitle")} empty>');
    const orders = code("src/components/shops/ShopMyOrdersView.tsx");
    expect(orders).toContain('<ShopsNotice title={t("shb.ord.none")} empty>');
    expect(orders).toContain('<Button asChild size="sm" className="btn-grad-primary mt-3 rounded-full">');
    expect(enShopsBrowse["shb.ord.noneBody"]).toMatch(/small businesses near you/);
    expect(esShopsBrowse["shb.ord.noneBody"]).toMatch(/pequeños negocios/);
  });
  it("V-462: the seller page is titled My shop", () => {
    expect(enShopsBrowse["shb.dash.pageTitle"]).toBe("My shop");
    expect(esShopsBrowse["shb.dash.pageTitle"]).toBe("Mi tienda");
    expect(code("src/pages/shops/ShopDashboardPage.tsx")).not.toContain('title={t("shb.tab.shop")}');
    expect(code("src/components/shops/ShopDashboardView.tsx")).not.toContain('title={t("shb.tab.shop")}');
  });
  it("V-471: the open-a-shop intro explains the business page in plain words", () => {
    expect(enShopEdit["sed.intro"]).not.toMatch(/business profile/);
    expect(enShopEdit["sed.intro"]).toMatch(/Sell what you make to people nearby\./);
  });
  it("V-473: every form legend wears the field label style; day names match the times", () => {
    for (const f of ["src/components/shops/ShopHoursFields.tsx", "src/components/shops/ShopParishesField.tsx", "src/components/shops/ShopOffersFields.tsx"]) {
      expect(code(f)).not.toContain('<legend className="text-ds-13 font-medium">');
      expect(code(f)).toContain("<legend className={SHOP_FORM_LEGEND}>");
    }
    expect(code("src/components/shops/ShopHoursFields.tsx")).toContain("text-ds-15 font-normal text-foreground\">{day}</Label>");
  });
  it("V-474 / V-475: checkbox labels add no stray bottom margin, and their hints are 13px", () => {
    const offers = code("src/components/shops/ShopOffersFields.tsx");
    expect(offers.match(/className="mb-0 flex min-h-11/g)?.length).toBe(3);
    expect(offers).not.toContain("text-ds-11");
    expect(enShopsBrowse["shb.edit.quotesServicesHint"]).toMatch(/They pay for it in the app\./);
  });
  it("V-476: the parish chip's remove mark is large", () => {
    expect(code("src/components/shops/ShopParishesField.tsx")).toContain('size="iconCompact" className="text-ds-20 leading-none text-muted-foreground"');
  });
  it("V-477: Copy hours is hidden, not greyed, while it would do nothing", () => {
    const hours = code("src/components/shops/ShopHoursFields.tsx");
    expect(hours).toContain("if (same) return null;");
    expect(hours).not.toContain("disabled={same}");
  });
  it("no em dashes in the new words", () => {
    for (const s of [
      enShopOrders["sho.sheet.send"], enShopOrders["sho.sheet.chargedOnlyIf"], enShopsBrowse["shb.hours.orderLater"],
      enShopsBrowse["shb.sp.cr.count"], enShopsBrowse["shb.ord.noneBody"], enShopEdit["sed.intro"], WORK_RECORD_ID_NOT_YET,
    ]) expect(s).not.toMatch(NO_EM_DASH);
  });
});
