/**
 * Declutter first-time-user audit 12-11, lane M6 (managing listings and seller boosts).
 *
 * @mutate src/lib/declutter/priceFloor.ts |   return floor.trim() === "" ? priceCents : dollarsToCents(floor); |   return dollarsToCents(floor);
 * @mutate src/components/declutter/DeclutterMineViews.tsx |   return listed > TOOLS_FIRST_AT; |   return false;
 * @mutate src/components/declutter/DeclutterManageListing.tsx |             {view === "delete" && item.status === "live" && ( |             {false && (
 * @mutate src/components/declutter/ShopSaleCard.tsx | data-shop-sale-locks="">{t("dt5.sale.locks")}</span> | data-shop-sale-locks=""></span>
 * @mutate supabase/migrations/20261212013600_ftud_m6_nudge_ignores_floor_at_price_rounds_stay_up.sql |        AND i.relist_count >= 3 |        AND true
 * @mutate supabase/migrations/20261212013600_ftud_m6_nudge_ignores_floor_at_price_rounds_stay_up.sql | CASE WHEN p_floor < p_current THEN p_floor ELSE 0 END | p_floor
 * @mutate supabase/migrations/20261212021000_ftud_m6_sale_real_percent.sql |            s.real_pct, |            s.percent_off::integer,
 * @mutate src/components/declutter/DeclutterItemView.tsx | t(it.status === "paused" ? "decl.item.previewPaused" : "decl.item.previewTitle") | t("decl.item.previewTitle")
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { priceEditorFloorCents } from "@/lib/declutter/priceFloor";
import { toolsAboveList, TOOLS_FIRST_AT } from "@/components/declutter/DeclutterMineViews";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
// The batch (Q178) moved the Selling tab's first-screen words to enDeclSellTabs.
import { enDeclSellTabs as enDeclSell } from "@/lib/i18n/enDeclSellTabs";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

const ROOT = process.cwd();
const code = (f: string) => blankComments(readFileSync(join(ROOT, f), "utf8"));
const DEFS = effectiveDefs(join(ROOT, "supabase/migrations"));
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "");

describe("FTUD-128: 'Lowest you'll take' is optional", () => {
  it("blank saves the price itself as the lowest (no drops, no counters); a typed amount is kept", () => {
    expect(priceEditorFloorCents("", 2500)).toBe(2500);
    expect(priceEditorFloorCents("  ", 2500)).toBe(2500);
    expect(priceEditorFloorCents("18", 2500)).toBe(1800);
  });
  it("the editor reads it through the helper and says blank is fine (EN + ES)", () => {
    const src = code("src/components/declutter/DeclutterManageListing.tsx");
    expect(src).toContain("const floorC = priceEditorFloorCents(floor, priceCents);");
    expect(src).toContain('t("lp.m.lowestBlank")');
    expect(enListingParts["lp.m.lowestBlank"]).toMatch(/blank/i);
    expect(esListingParts["lp.m.lowestBlank"]).toMatch(/blanco/i);
  });
});

describe("FTUD-130: the nudge ignores a lowest price at the price (server)", () => {
  it("the newest declutter_price_nudge_cents treats p_floor >= p_current as no floor", () => {
    const b = body("declutter_price_nudge_cents");
    expect(b.length).toBeGreaterThan(100);
    expect(b).toMatch(/CASE WHEN p_floor < p_current THEN p_floor ELSE 0 END/);
  });
});

describe("FTUD-133: renewals don't push; only the last round is told", () => {
  it("the newest declutter_listing_rounds_sweep only tells the last round and sends no 'Back up' notice", () => {
    const b = body("declutter_listing_rounds_sweep");
    expect(b.length).toBeGreaterThan(1000);
    expect(b).toMatch(/AND i\.relist_count >= 3/);
    expect(b).not.toContain("Back up for another 30 days");
  });
});

describe("FTUD-129: the keep-up off line matches what happens", () => {
  it("off says it comes down after about 4 months, with no round-by-round reminders (EN + ES)", () => {
    expect(enListingParts["lp.keepUpOff"]).toContain("comes down after about 4 months");
    expect(enListingParts["lp.keepUpOff"]).not.toMatch(/each round/);
    expect(enListingParts["lp.life"]).not.toMatch(/goes back up|each round/);
    expect(esListingParts["lp.keepUpOff"]).toContain("unos 4 meses");
    expect(esListingParts["lp.keepUpOff"]).not.toMatch(/cada ronda/);
  });
});

describe("FTUD-122: take down vs pause is spelled out", () => {
  it("rows say photos are deleted; take down offers Pause instead; the toast says new photos", () => {
    expect(enListingParts["lp.m.takeDownBody"]).toMatch(/Its photos are deleted\. You can list it again with new ones/);
    expect(enListingParts["lp.m.soldBody"]).toMatch(/can't be put back on sale/);
    // Owner 12-10 (api.ts markSoldElsewhere): a sold-elsewhere listing's photos STAY (the profile's Sold grid shows them).
    for (const k of ["lp.m.soldBody", "lp.m.soldWords"] as const) {
      expect(enListingParts[k]).not.toMatch(/delet/i);
      expect(esListingParts[k]).not.toMatch(/borra/i);
    }
    expect(enListingParts["lp.m.soldWords"]).toMatch(/photos and all/);
    expect(enListingParts["lp.m.tDeleted"]).toMatch(/new photos/);
    expect(esListingParts["lp.m.tDeleted"]).toMatch(/fotos nuevas/);
    const src = code("src/components/declutter/DeclutterManageListing.tsx");
    expect(src).toMatch(/view === "delete" && item\.status === "live" && \([\s\S]{0,300}pause\.mutate\(undefined\)[\s\S]{0,200}t\("lp\.m\.pauseInstead"\)/);
  });
});

describe("FTUD-121: a sale waiting on the buyer needs nothing from the seller", () => {
  it("the line leads with 'by itself', the sheet names the cost, and Cancel is a quiet link for paid sales", () => {
    expect(enDeclSell["dsl.sw.paid.line"]).toMatch(/goes back on sale by itself/);
    expect(esDeclSell["dsl.sw.paid.line"]).toMatch(/vuelve a la venta solo/);
    expect(enDeclSell["dsl.sw.paid.body"]).toMatch(/you can list it again from History/); // DSE-13: its photos stay
    const src = code("src/components/declutter/DeclutterSalesWaiting.tsx");
    expect(src).toMatch(/kind === "paid" \? \(\s*<InlineTextButton[^>]*data-waiting-cancel-quiet/);
  });
});

describe("FTUD-124: tools above a long list", () => {
  it("over the threshold the Tools group renders before the lists", () => {
    expect(TOOLS_FIRST_AT).toBeGreaterThan(5);
    expect(toolsAboveList(TOOLS_FIRST_AT + 1)).toBe(true);
    expect(toolsAboveList(3)).toBe(false);
    const src = code("src/components/declutter/DeclutterMineViews.tsx");
    const first = src.indexOf("{toolsFirst && tools}");
    const lists = src.indexOf('{show("listings") && listings}');
    const last = src.indexOf("{!toolsFirst && tools}");
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(lists);
    expect(last).toBeGreaterThan(lists);
  });
});

describe("FTUD-132: the sale sheet says what a sale locks", () => {
  it("one line on the sheet, and the error says lower (EN + ES)", () => {
    expect(enDeclTop5["dt5.sale.locks"]).toMatch(/can't lower prices/);
    expect(esDeclTop5["dt5.sale.locks"]).toMatch(/no puede bajar precios/);
    expect(enDeclErrors["de.sale_running"]).toBe("End your sale to lower prices.");
    expect(esDeclErrors["de.sale_running"]).toBe("Termine su oferta para bajar precios.");
    expect(code("src/components/declutter/ShopSaleCard.tsx")).toContain('{t("dt5.sale.locks")}');
  });
});

describe("FTUD-131: the sale line is this listing's own cut", () => {
  it("the newest declutter_item_demand returns the per-listing percent, capped at the sale's", () => {
    const b = body("declutter_item_demand");
    expect(b.length).toBeGreaterThan(1000);
    expect(b).toMatch(/LEAST\(ss\.percent_off, round\(\(x\.before_cents - x\.sale_cents\) \* 100\.0 \/ NULLIF\(x\.before_cents, 0\)\)\)::integer AS real_pct/);
    expect(b).toMatch(/\bs\.real_pct,/);
    expect(b).not.toMatch(/\bs\.percent_off::integer,/);
  });
});

describe("FTUD-127: a paused listing can be previewed", () => {
  it("the Preview row shows for paused, and the preview banner says it's paused (EN + ES)", () => {
    expect(code("src/components/declutter/DeclutterManageListing.tsx")).toContain('{item.status === "live" || paused ? (');
    expect(code("src/components/declutter/DeclutterItemView.tsx")).toContain('t(it.status === "paused" ? "decl.item.previewPaused" : "decl.item.previewTitle")');
    expect(enDeclutter["decl.item.previewPaused"]).toMatch(/^Paused\./);
    expect(esDeclutter["decl.item.previewPaused"]).toMatch(/^En pausa\./);
  });
});
