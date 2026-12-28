/**
 * Fix queue 12-03, Q4-65 (Declutter: Selling tab and seller tools). One test per finding, tagged with its id; the
 * copy-only findings each check their new words in both languages.
 *
 * @mutate src/components/declutter/myItemsQuery.ts | new Set(["reserved", "sold", "completed"]) | new Set(["sold", "completed"])
 * @mutate src/components/declutter/myItemsQuery.ts | new Set(["withdrawn", "sold_elsewhere", "removed", "rejected"]) | new Set(["withdrawn", "sold_elsewhere"])
 * @mutate src/components/declutter/DeclutterTakenDown.tsx | : item.status === "removed" ? t("dsl.hist.removed") | : false ? t("dsl.hist.removed")
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |  destructive={asking?.status === "draft"} |
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <span className="block text-ds-13 text-muted-foreground">{t("lp.m.takeDownBody")}</span> |
 * @mutate supabase/migrations/20261211004000_q4_80_dec361_set_price_makes_private_row.sql |      SET price_cents = greatest(price_cents, p_price_cents), |      SET
 * @mutate supabase/migrations/20261211004000_q4_80_dec361_set_price_makes_private_row.sql |     OR EXISTS (SELECT 1 FROM public.declutter_item_price_drops d WHERE d.item_id = p_item_id) |
 *
 * FTU-0854's server half runs on PGlite in src/test/pglite/q465RaiseAPriceListedTooLow.pglite.mjs (NEW_MIGRATION=skip:
 * 6 FAIL on the previous definition; after: ALL PASS, applied 3x).
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { isListingsRow, PAST_LISTING } from "@/components/declutter/myItemsQuery";
import { TakenDownSection } from "@/components/declutter/DeclutterTakenDown";
import type { DeclutterItem } from "@/lib/declutter/api";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { newestFunction } from "@/test/helpers/parityReaders";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";

afterEach(cleanup);
const src = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));
const item = (id: string, status: DeclutterItem["status"]) =>
  ({ id, status, title: `Lamp ${id}`, category: "home", current_price_cents: 2000 }) as DeclutterItem;

describe("Q4-65 Selling tab and seller tools", () => {
  it("DEC-362 FTU-1201: a reserved listing is its waiting card only, not a Your listings row too (a search still finds it)", () => {
    expect(isListingsRow({ status: "reserved" })).toBe(false);
    expect(isListingsRow({ status: "reserved" }, true)).toBe(true);
    expect(isListingsRow({ status: "live" })).toBe(true);
  });

  it("FTU-1189: rejected and removed listings move to Selling history, with their own words and a link to why", () => {
    for (const s of ["removed", "rejected"] as const) {
      expect(PAST_LISTING.has(s)).toBe(true);
      expect(isListingsRow({ status: s })).toBe(false);
    }
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TakenDownSection items={[item("r1", "removed"), item("r2", "rejected"), item("w1", "withdrawn")]} /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByText("Taken down by Louisiana Helpr. Open it to see why.")).toBeTruthy();
    expect(screen.getByText("Not approved. Open it to see why.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lamp r1" }).getAttribute("href")).toBe("/declutter/item/r1");
    expect(screen.getByRole("link", { name: "Lamp r2" }).getAttribute("href")).toBe("/declutter/item/r2");
    expect(screen.queryByRole("link", { name: "Lamp w1" })).toBeNull();
    // The history list in Selling takes every past listing, not only withdrawn and sold elsewhere.
    expect(src("src/components/declutter/DeclutterMineViews.tsx")).toMatch(/const takenDown = \(mine\.data \?\? \[\]\)\.filter\(\(i\) => PAST_LISTING\.has\(i\.status\)\)/);
    expect(esDeclutter["dsl.hist.removed"]).toBeTruthy();
    expect(esDeclutter["dsl.hist.rejected"]).toBeTruthy();
  });

  it("DEC-358 FTU-1187: Manage says Take down, not Delete, for what is a take-down kept in history", () => {
    expect(enListingParts["lp.m.delete"]).toBe("Take down");
    expect(enListingParts["lp.m.takeDownBody"]).toBe("Its photos are deleted. You can list it again with new ones. Pausing keeps them."); // FTUD-122; DSE-13: it can be listed again
    expect(enListingParts["lp.m.tDelete"]).toBe("Take this listing down?");
    expect(enListingParts["lp.m.tDeleted"]).toBe("Taken down. {title} is under History in Selling. To sell it again, you'll add new photos."); // FTUD-122
    // FTU-0854 (this packet, later): a price listed too low is raised in place, so lp.m.pRaise no longer sends the
    // seller to take it down; the loop below still holds it to no "Delete".
    for (const k of ["lp.m.delete", "lp.m.tDelete", "lp.m.tDeleted", "lp.m.deleting", "lp.m.pRaise"] as const) {
      expect(enListingParts[k]).not.toMatch(/\bDelet/);
      expect(esListingParts[k]).not.toMatch(/Borr/);
    }
    expect(esListingParts["lp.m.takeDownBody"]).toBeTruthy();
    expect(src("src/components/declutter/DeclutterManageListing.tsx")).toContain('{t("lp.m.takeDownBody")}');
  });

  it("DEC-359 FTU-1186: deleting a draft says it is gone for good, and the confirm is red", () => {
    expect(enDeclutter["decl.sl.draftWords"]).toBe("Its photos and details are deleted for good. This can't be undone.");
    expect(enDeclutter["decl.sl.draftWords"]).not.toMatch(/history/i);
    expect(esDeclutter["decl.sl.draftWords"]).not.toMatch(/historial/i);
    expect([src("src/components/declutter/DeclutterHomeView.tsx"), src("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n")).toMatch(/testId="declutter-take-down" destructive=\{asking\?\.status === "draft"\}/);
  });

  it("FTU-1190: the lowest price note and Answer offers for me say lower offers get countered at it", () => {
    expect(enListingParts["lp.m.lowestNote"]).toBe("Only you see this, unless Answer offers for me is on: then lower offers are countered at this price.");
    expect(enListingParts["lp.or.autoLine"]).toBe("Offers at or above your lowest price are accepted at once. Lower offers get a counter at your lowest price, so those buyers see it.");
    expect(esListingParts["lp.m.lowestNote"]).toContain("Responder ofertas por mí");
    expect(esListingParts["lp.or.autoLine"]).toContain("contraoferta con su precio más bajo");
  });
});

describe("Q4-65 FTU-0854: a price set too low can be raised", () => {
  const slp = newestFunction("declutter_set_listing_price");
  const body = blankSqlComments(slp.body).replace(/\s+/g, " ");

  it("FTU-0854: the newest Change price takes a raise above the listed price as the new listed price", () => {
    // Restated with this rule kept by 20261211004000 (Q4-80 DEC-361: the missing private row is made).
    expect(slp.file).toContain("20261211004000_q4_80_dec361_set_price_makes_private_row.sql");
    expect(body).toContain("SET price_cents = greatest(price_cents, p_price_cents), current_price_cents = p_price_cents,");
  });

  it("FTU-0854: the raise stays refused once a buyer has acted on the listing", () => {
    const gate = body.slice(body.indexOf("IF p_price_cents > v_item.price_cents AND ("), body.indexOf("RAISE EXCEPTION 'price_above_listed'"));
    expect(gate.length).toBeGreaterThan(100);
    for (const part of [
      "o.status IN ('open', 'accepted') OR o.saver_offer_id IS NOT NULL OR o.auto_liker",
      "FROM public.declutter_saver_offer_sends s WHERE s.item_id = p_item_id",
      "FROM public.declutter_cart_items c WHERE c.item_id = p_item_id AND c.status = 'in_cart'",
      "FROM public.declutter_item_price_drops d WHERE d.item_id = p_item_id",
      "FROM public.declutter_shop_sale_items x WHERE x.item_id = p_item_id AND x.restored_at IS NULL",
    ]) expect(gate, part).toContain(part);
  });

  it("FTU-0854: the price editor sends a raise and says what it does; the refusal says why, in both languages", () => {
    const ui = src("src/components/declutter/DeclutterManageListing.tsx");
    expect(ui).not.toContain(": priceCents > item.price_cents");
    expect(ui).toContain('{raising && !problem && (');
    expect(enListingParts["lp.m.pRaise"]).toBe("This is more than the {price} you listed it at. If no one has made an offer yet, it becomes the new price.");
    expect(esListingParts["lp.m.pRaise"]).toBe("Esto es más que los {price} con que lo publicó. Si nadie ha hecho una oferta todavía, este será el nuevo precio.");
    const en = "Someone already has an offer or a lower price on it, so it can't go above the price you listed it at. You can pause it instead.";
    expect(enDeclErrors["de.price_above_listed"]).toBe(en);
    expect(DECLUTTER_ERROR_COPY.price_above_listed).toBe(en);
    expect(esDeclErrors["de.price_above_listed"]).toBe("Alguien ya tiene una oferta o un precio más bajo, así que no puede subir por encima del precio con que lo publicó. Puede pausarlo.");
    for (const w of [enListingParts["lp.m.pRaise"], en]) expect(w).not.toMatch(/—|Take it down/);
  });
});
