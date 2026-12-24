/**
 * Shops audit 12-03, Medium/Low lane 03 (owner 12-15): copy and small-rule fixes, each pinned to its finding id.
 *
 * @mutate src/lib/i18n/enShopsBrowse.ts | "shb.edit.quotesHint": "Buyers ask from your shop page, and you answer with a price under Needs you. They pay in full when they accept it." | "shb.edit.quotesHint": "Buyers ask from your shop page, and you answer with a price from your Shop tab. You choose how they pay there."
 * @mutate src/components/shops/ShopCustomOrdersPicker.tsx | <ShopSettingSaved show={save.isSuccess && pick.landed} text={t("shb.set.savedRequests")} /> | <ShopSettingSaved show={save.isSuccess && pick.landed} text={t("shb.set.saved")} />
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

const code = (rel: string) => blankComments(readFileSync(rel, "utf8"));

describe("SHO-100: custom-order words match the one choice that exists", () => {
  it("the Edit-shop hints say buyers pay in full, never 'how they pay on your Shop tab'", () => {
    for (const k of ["shb.edit.quotesHint", "shb.edit.quotesServicesHint"] as const) {
      expect(enShopsBrowse[k], k).toMatch(/pay in full when they accept it/);
      expect(enShopsBrowse[k], k).not.toMatch(/Shop tab/);
      expect(esShopsBrowse[k].length, k).toBeGreaterThan(100);
      expect(esShopsBrowse[k], k).not.toMatch(/pestaña Tienda/);
    }
  });
  it("the custom-orders picker says new REQUESTS use a saved choice", () => {
    expect(enShopsBrowse["shb.set.savedRequests"]).toBe("Saved. New requests use it.");
    expect(code("src/components/shops/ShopCustomOrdersPicker.tsx")).toMatch(/<ShopSettingSaved show=\{save\.isSuccess && pick\.landed\} text=\{t\("shb\.set\.savedRequests"\)\} \/>/);
  });
});

// @mutate src/components/shops/ShopsHomeView.tsx | <ShopDashboardView embedded header={(id) => <MyShopActions shopId={id} />} footer={<ShopSettings />} /> | <ShopDashboardView embedded />
describe("SHO-099: /shops/dashboard is the same screen as the Shop tab", () => {
  it("the one screen (SHO-250) passes the header (See my shop / Share my shop) and footer (Licensed & Insured)", () => {
    const want = /<ShopDashboardView embedded header=\{\(id\) => <MyShopActions shopId=\{id\} \/>\} footer=\{<ShopSettings \/>\} \/>/;
    expect(code("src/pages/shops/ShopDashboardPage.tsx")).toContain("<Navigate to={shopTabUrl(search, hash)} replace />");
    expect(code("src/components/shops/ShopsHomeView.tsx")).toMatch(want);
  });
});

// @mutate src/components/shops/ShopHandoverSettingsRow.tsx | <span className="block text-ds-11 text-muted-foreground" data-testid="shop-handover-summary">{summary}</span> | <span className="block text-ds-11 text-muted-foreground" data-testid="shop-handover-summary">{tr("shb.set.handoverSub")}</span>
describe("SHO-103: the closed Pickup and delivery row says what is set", () => {
  it("names delivery and Helpr delivery once they are on, and offers delivery when nothing changed", async () => {
    const { handoverSummary } = await import("@/components/shops/ShopHandoverSettingsRow");
    expect(handoverSummary("in_person", { delivers: false, fee_cents: 0, radius_miles: 10, helpr_delivery: false })).toBe("Buyers pick up from you. Tap to add delivery.");
    expect(handoverSummary("in_person", { delivers: true, fee_cents: 500, radius_miles: 10, helpr_delivery: true })).toBe("In person · You deliver up to 10 miles for $5 · Helpr delivery on");
    expect(handoverSummary("porch", { delivers: true, fee_cents: 0, radius_miles: 4 })).toBe("Left out for pickup · You deliver free up to 4 miles");
    expect(code("src/components/shops/ShopHandoverSettingsRow.tsx")).toMatch(/data-testid="shop-handover-summary">\{summary\}</);
  });
});

// @mutate src/components/shops/ShopDashboardProducts.tsx |           <HideSectionCreateFab active={addOnScreen} /> | {null}
// @mutate src/components/shops/ShopDashboardProducts.tsx |                   <Link to={`/shops/mine#edit-item=${encodeURIComponent(i.id)}`} | <Link to="/shops/mine"
describe("SHO-125 / SHO-107: the dashboard's Products", () => {
  it("rows open their item, Edit products lands on the list, options say From, the floating Add steps aside", async () => {
    const { itemPriceWords } = await import("@/components/shops/ShopDashboardProducts");
    const { t } = await import("@/lib/i18n/language");
    expect(itemPriceWords({ price_cents: 1200 }, true, t)).toBe("From $12");
    expect(itemPriceWords({ price_cents: 1200 }, false, t)).toBe("$12");
    const src = code("src/components/shops/ShopDashboardProducts.tsx");
    expect(src).toMatch(/<Link to=\{`\/shops\/mine#edit-item=\$\{encodeURIComponent\(i\.id\)\}`\}/);
    expect(src).toMatch(/to="\/shops\/mine#shop-my-items"/);
    expect(src).toMatch(/<HideSectionCreateFab active=\{addOnScreen\} \/>/);
    expect(code("src/components/shops/ShopEditView.tsx")).toMatch(/SECTION_HASHES = new Set\(\[[^\]]*"#shop-my-items"/);
    expect(code("src/components/shops/ShopItemsSection.tsx")).toMatch(/\{itemPriceWords\(item, hasOptions, t\)\}/);
  });
});
