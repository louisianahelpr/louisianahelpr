/**
 * Shops audit 12-03, Medium/Low lane 03 (owner 12-15): copy and small-rule fixes, each pinned to its finding id.
 *
 * @mutate src/lib/i18n/enShopsBrowse.ts | you send a price. They pay in full when they accept it." | you send a price. You choose how they pay on your Shop tab."
 * @mutate src/components/shops/ShopCustomOrdersPicker.tsx | <ShopSettingSaved show={save.isSuccess} text={t("shb.set.savedRequests")} /> | <ShopSettingSaved show={save.isSuccess} />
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
      expect(esShopsBrowse[k], k).not.toMatch(/pestaña Tienda/);
    }
  });
  it("the custom-orders picker says new REQUESTS use a saved choice", () => {
    expect(enShopsBrowse["shb.set.savedRequests"]).toBe("Saved. New requests use it.");
    expect(code("src/components/shops/ShopCustomOrdersPicker.tsx")).toMatch(/<ShopSettingSaved show=\{save\.isSuccess\} text=\{t\("shb\.set\.savedRequests"\)\} \/>/);
  });
});

// @mutate src/pages/shops/ShopDashboardPage.tsx | <ShopDashboardView embedded header={(id) => <MyShopActions shopId={id} />} footer={<ShopSettings />} /> | <ShopDashboardView embedded />
describe("SHO-099: /shops/dashboard is the same screen as the Shop tab", () => {
  it("both pass the same header (See my shop / Share my shop) and footer (Licensed & Insured)", () => {
    const want = /<ShopDashboardView embedded header=\{\(id\) => <MyShopActions shopId=\{id\} \/>\} footer=\{<ShopSettings \/>\} \/>/;
    expect(code("src/pages/shops/ShopDashboardPage.tsx")).toMatch(want);
    expect(code("src/components/shops/ShopsHomeView.tsx")).toMatch(want);
  });
});
