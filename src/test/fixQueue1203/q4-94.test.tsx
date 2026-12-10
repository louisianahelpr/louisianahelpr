/**
 * Fix queue 1203, packet Q4-94 (mixed small items). One test per finding, named by its id.
 * Findings: Deep audits 1203/Declutter/findings.json (DEC-), First-time user audit 1203/visual-findings.json (V-) and
 * full-audit-findings-from-journal.json item 1193 (FTU-1193).
 *
 * The SQL runs verbatim in PGlite: src/test/pglite/fixQueueQ494.pglite.mjs (18 PASS; 9 FAILED with
 * NEW_MIGRATION=skip). These tests read the NEWEST definitions so a later restatement cannot quietly undo them.
 *
 * @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql |     IF r.seller_sent AND r.awaiting = 'buyer' THEN |     IF false THEN
 * @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql |       ELSIF public.declutter_member_out(v_line.buyer_id) THEN |       ELSIF false THEN
 * @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql |     IF r.buyer_id IS DISTINCT FROM p_buyer THEN |     IF true THEN
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | return tr("dof.st.voidedSeller.own_hold"); | return tr("dof.st.voided.own_hold");
 * @mutate src/components/declutter/ShopSaleCard.tsx |       toast(tomorrow ? t("dt5.sale.set") : shopSaleStartedWords(pct, reach)); |       toast(tomorrow ? t("dt5.sale.set") : t("dt5.sale.started"));
 * @mutate src/components/shops/ShopsHomeView.tsx | <ShopsBrowseEnd hasShop={!noShop} /> | <BrowseEndCard />
 * @mutate src/components/shops/ShopBrowseCard.tsx |   const letter = shopInitials(shop.name) ? <ShopInitials name={shop.name} /> : | const letter = shop.name.trim().charAt(0).toUpperCase() \|\|
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));

import { offerChipWords } from "@/components/declutter/DeclutterOffersSection";
import { refusedForItemState } from "@/lib/declutter/itemStateRefusal";
import { shopSaleStartedWords } from "@/components/declutter/ShopSaleCard";
import { ShopsBrowseEnd } from "@/components/shops/ShopsBrowseParts";
import { ShopBrowseCard } from "@/components/shops/ShopBrowseCard";
import { ShopHero } from "@/components/shops/ShopProfile";
import { shopInitials } from "@/components/shops/ShopInitials";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import type { ShopCard } from "@/lib/shops/api";

const REPO = resolve(__dirname, "..", "..", "..");
const defs = effectiveDefs(resolve(REPO, "supabase/migrations"));
const flat = (fn: string) => {
  const d = defs.get(fn);
  expect(d, `${fn} has a CREATE in the migrations`).toBeTruthy();
  return blankSqlComments(d?.stmt ?? "").replace(/\s+/g, " ");
};
const src = (rel: string) => blankComments(readFileSync(resolve(REPO, rel), "utf8"));

const shop = (over: Partial<ShopCard> = {}): ShopCard => ({
  id: "s1", name: "Bayou Candle Co", category: "candles", area_label: "Lafayette", pin_lat: 30.2, pin_lng: -92, miles: 2,
  rating: null, review_count: 0, hours: [], paused: false, cover_ref: null, logo_ref: null,
  badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false },
  category_label: "Candles", group_slug: "crafts",
  ...over,
});

describe("Q4-94", () => {
  it("DEC-133: a refused Buy now reads the item again (confirmed fixed on the train by Q4-44 / DEC-062)", () => {
    expect(refusedForItemState(new Error("item_not_available"))).toBe(true);
    expect(refusedForItemState(new Error("price_changed"))).toBe(true);
    const panel = src("src/components/declutter/DeclutterOfferPanel.tsx");
    const buy = panel.slice(panel.indexOf("const buy = useMutation"), panel.indexOf("const confirmBuy"));
    expect(buy).toContain("onError: (err) => { rereadIfItemChanged(err); toast.error(declutterErrorMessage(err)); }");
    expect(panel).toContain('if (refusedForItemState(err)) void qc.invalidateQueries({ queryKey: ["declutter", "item", item.id] });');
  });

  it("DEC-086: a saver or auto-liker offer that runs out tells the saver it ended and sends the seller nothing per saver", () => {
    const sweep = flat("declutter_deadline_sweep");
    expect(sweep).toContain("(o.saver_offer_id IS NOT NULL OR coalesce(o.auto_liker, false)) AS seller_sent");
    const branch = sweep.slice(sweep.indexOf("IF r.seller_sent AND r.awaiting = 'buyer' THEN"));
    expect(branch.length).toBeLessThan(sweep.length);
    const head = branch.slice(0, branch.indexOf("END IF;"));
    expect(head).toContain("'The seller''s offer on \"%s\" ended. Nothing was charged.'");
    expect(head).toContain("CONTINUE;");
    expect(head).not.toContain("r.seller_id, 'expired'");
  });

  it("DEC-500: a buyer who is out of Declutter (3 strikes or a ban) gets no missed_checkout strike for a refused checkout", () => {
    const sweep = flat("declutter_deadline_sweep");
    const out = sweep.indexOf("ELSIF public.declutter_member_out(v_line.buyer_id) THEN");
    const strike = sweep.indexOf("PERFORM public.declutter_give_strike(v_line.buyer_id, 'buyer', 'missed_checkout'");
    expect(out).toBeGreaterThan(0);
    expect(strike).toBeGreaterThan(out);
    const branch = sweep.slice(out, sweep.indexOf(" ELSE ", out));
    expect(branch).not.toContain("declutter_give_strike");
    expect(branch).toContain("this adds no strike");
    expect(branch).toContain("declutter_reopen_voided_offers(v_line.id)");
    expect(sweep).toContain("'buyer_out_without_strike', v_buyer_out");
  });

  it("DEC-088: the taker's own open offer gets no 'on hold for another buyer' notice and reads own_hold on its card", () => {
    const take = flat("declutter_take_item");
    const loop = take.slice(take.indexOf("voided_by_line = v_line"), take.indexOf("END LOOP;"));
    expect(loop).toContain("IF r.buyer_id IS DISTINCT FROM p_buyer THEN PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item on hold for another buyer'");
    expect(flat("declutter_my_offers")).toContain("WHERE c.id = o.voided_by_line AND c.buyer_id = o.buyer_id) THEN 'own_hold'");

    expect(offerChipWords({ status: "voided", my_side: "buyer", close_reason: "own_hold" })).toBe("You're getting this one");
    expect(offerChipWords({ status: "voided", my_side: "seller", close_reason: "own_hold" })).toBe("They're buying it");
    expect(offerChipWords({ status: "voided", my_side: "buyer", close_reason: "hold" })).toBe("On hold for another buyer");
    expect(esDeclOffers["dof.st.voided.own_hold"]).toBeTruthy();
    expect(esDeclOffers["dof.st.voidedSeller.own_hold"]).toBeTruthy();
    expect(enDeclOffers["dof.st.voidedSeller.own_hold"]).toBe("They're buying it");
  });

  it("FTU-1193: a started shop sale says how many listings went down and why the rest didn't", () => {
    expect(shopSaleStartedWords(20, { lowered: 4, total: 6 })).toBe("Your sale is on. 4 of 6 listings are 20% off. The rest are already at their lowest price.");
    expect(shopSaleStartedWords(20, { lowered: 3, total: 3 })).toBe("Your sale is on. 3 listings are 20% off.");
    expect(shopSaleStartedWords(20, { lowered: 0, total: 5 })).toBe(enDeclTop5["dt5.sale.startedNone"]);
    expect(shopSaleStartedWords(20, null)).toBe("Your sale is on.");
    for (const k of ["dt5.sale.startedAll", "dt5.sale.startedSome", "dt5.sale.startedNone"] as const) expect(esDeclTop5[k], k).toBeTruthy();
    const card = src("src/components/declutter/ShopSaleCard.tsx");
    expect(card).toContain("fetchShopSaleReach(saleId, userId)");
    expect(card).toContain('toast(tomorrow ? t("dt5.sale.set") : shopSaleStartedWords(pct, reach));');
    const tools = src("src/lib/declutter/sellerTools.ts");
    expect(tools).toContain('supabase.from("declutter_shop_sale_items").select("item_id").eq("sale_id", saleId)');
  });

  it("V-441: the end of the Shops list says Shops are new and offers a free shop and Declutter", () => {
    const { unmount } = render(<MemoryRouter><ShopsBrowseEnd hasShop={false} /></MemoryRouter>);
    expect(screen.getByText("Shops are new. More local makers are joining every week.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open your own shop (free)" }).getAttribute("href")).toBe("/shops/mine");
    expect(screen.getByRole("link", { name: "Browse Declutter for secondhand finds" }).getAttribute("href")).toBe("/declutter");
    expect(screen.queryByText("That's everything for now.")).toBeNull();
    unmount();
    render(<MemoryRouter><ShopsBrowseEnd hasShop /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: "Open your own shop (free)" })).toBeNull();
    for (const k of ["shb.end.title", "shb.end.open", "shb.end.declutter"] as const) expect(esShopsBrowse[k], k).toBeTruthy();
    expect(enShopsBrowse["shb.end.title"]).not.toMatch(/—|!/);
    expect(src("src/components/shops/ShopsHomeView.tsx")).toContain("<ShopsBrowseEnd hasShop={!noShop} />");
  });

  it("V-440: a shop with no logo or cover shows its own initials on a tint and its category tint, never a bare letter or blank band", () => {
    expect(shopInitials("Bayou Candle Co")).toBe("BC");
    expect(shopInitials("helpr")).toBe("H");
    expect(shopInitials("  ")).toBe("");
    const { container, unmount } = render(<MemoryRouter><ShopBrowseCard shop={shop()} category="Candles" group="crafts" /></MemoryRouter>);
    const marks = [...container.querySelectorAll("[data-shop-initials]")];
    expect(marks.length).toBe(2); // the phone row and the desktop card
    for (const m of marks) {
      expect(m.textContent).toBe("BC");
      expect(m.className).toMatch(/bg-\[hsl/);
    }
    unmount();
    const hero = render(<MemoryRouter><ShopHero name="Bayou Candle Co" categoryLabel="Candles" areaLabel="Lafayette" storefront={false} photos={[]} badges={null} hours={[]} /></MemoryRouter>);
    expect(hero.container.querySelector("[data-photo-placeholder]")).toBeTruthy();
    expect(hero.container.querySelector("[data-shop-initials]")?.textContent).toBe("BC");
    expect(hero.container.innerHTML).not.toContain("bg-gradient-to-br");
  });
});
