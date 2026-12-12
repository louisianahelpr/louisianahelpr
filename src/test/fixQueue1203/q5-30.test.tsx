/**
 * Fix queue Q5-30 (Declutter Selling tab and seller tools): DEC-380, DEC-372 + FTU-0866 + FTU-1210, DEC-371, DEC-374,
 * DEC-378, DEC-377, DEC-370. DEC-370's database behaviour is src/test/pglite/declutterShopSaleNotices.pglite.mjs
 * (6 PASS; NEW_MIGRATION=skip 5 FAIL); this file pins the migration text.
 * @mutate src/components/declutter/KeepUpRow.tsx | {keepUpSettingLine(on)} | {t("lp.keepUpExplainer")}
 * @mutate src/lib/declutter/sellerDefaults.ts |   if (!data \|\| data.length === 0) throw | if (false) throw
 * @mutate src/components/declutter/AutoFreeRow.tsx |   if (state.isLoading) return <Row | if (state.isLoading) return null; <Row
 * @mutate src/components/declutter/DeclutterOfferRules.tsx | {on && floorReady && !floorUsable && ( | {on && !floorUsable && (
 * @mutate src/components/declutter/BulkActions.tsx | {!allFree && <Button | {true && <Button
 * @mutate src/lib/i18n/enDeclTop5.ts | "dt5.away.go": "Pause while I'm away" | "dt5.away.go": "Go away"
 * @mutate src/pages/declutter/DeclutterSettingsPage.tsx | name !== "Meetup times" \|\| meetupOffered | true
 * @mutate supabase/migrations/20261211210200_q5_30_shop_sale_notices.sql | 'Your sale ended. Prices are back.' | 'ended'
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const db = vi.hoisted(() => ({ rows: [] as unknown[] | null }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ upsert: () => ({ select: async () => ({ data: db.rows, error: null }) }) }) },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchAutoFreeDays: () => new Promise(() => undefined),
  fetchHaulOptIn: () => new Promise(() => undefined),
  fetchMyItemPrivate: async () => null,
  pauseListing: async () => "paused", relistListing: async () => "live", markSoldElsewhere: async () => undefined,
  fetchMyAway: async () => null, fetchSellerAwayUntil: async () => null,
}));

import { KeepUpSwitch, type KeepUp } from "@/components/declutter/KeepUpRow";
import { AutoFreeRow } from "@/components/declutter/AutoFreeRow";
import { DeclutterOfferRules } from "@/components/declutter/DeclutterOfferRules";
import { BulkBar } from "@/components/declutter/BulkActions";
import { saveSellerDefaults, SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import type { DeclutterItem } from "@/lib/declutter/api";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const keep = (on: boolean, round: KeepUp["round"] = null) => ({ itemId: "i1", state: { data: on, isLoading: false, isError: false }, flip: { isPending: false, mutate: vi.fn() }, on, round }) as unknown as KeepUp;

describe("Q5-30", () => {
  it("DEC-372 + FTU-0866 + FTU-1210: with Keep it up off the line is the off rule and names the round end; on says it renews", () => {
    wrap(<KeepUpSwitch keep={keep(false, { listedUntil: "2026-12-29T18:00:00Z", round: 2 })} rowClassName="r" as="div" />);
    expect(screen.getByText(/comes down after about 4 months/)).toBeInTheDocument(); // FTUD-121..133: the off rule in plain words
    expect(screen.queryByText(/It renews every 30 days/)).toBeNull();
    expect(screen.getByText(/This round ends .* \(round 2 of 4\)\./)).toBeInTheDocument();
  });
  it("DEC-372: with it on there is no round end and the line says it is put back up", () => {
    wrap(<KeepUpSwitch keep={keep(true, { listedUntil: "2026-12-29T18:00:00Z", round: 2 })} rowClassName="r" as="div" />);
    expect(screen.getByText(/put it back up every 30 days/)).toBeInTheDocument();
    expect(screen.queryByText(/This round ends/)).toBeNull();
  });
  it("DEC-372: the round line exists in English and Spanish", () => {
    expect(enListingParts["lp.keepUpRound"]).toContain("{date}");
    expect(esListingParts["lp.keepUpRound"]).toContain("{n}");
  });

  it("DEC-371: a save that wrote no row is an error, not Saved", async () => {
    db.rows = [];
    await expect(saveSellerDefaults("u1", SELLER_DEFAULTS)).rejects.toThrow("seller_defaults_not_saved");
    db.rows = [{ member_id: "u1" }];
    await expect(saveSellerDefaults("u1", SELLER_DEFAULTS)).resolves.toBe(true);
  });
  it("DEC-371: the form shows the saved choices, then reads the stored row back", () => {
    const src = readFileSync("src/components/declutter/DeclutterListingDefaults.tsx", "utf8");
    expect(src).toContain('qc.invalidateQueries({ queryKey: ["declutter", "seller-defaults", userId] })');
  });

  it("DEC-380: a row still loading draws a skeleton instead of nothing", () => {
    const { container } = wrap(<ul><AutoFreeRow itemId="i1" rowClassName="r" /></ul>);
    expect(container.querySelector("[data-row-skeleton]")).not.toBeNull();
  });
  it("DEC-380: Lowest you'll take: Not set waits for the manage state", () => {
    const props = { itemId: "i1", priceCents: 2000, acceptsOffers: true, floorCents: null, rowClassName: "r" };
    const { container, rerender } = wrap(<ul><DeclutterOfferRules {...props} floorReady={false} /></ul>);
    expect(container.querySelector("[data-offer-floor]")).toBeNull();
    rerender(<QueryClientProvider client={new QueryClient()}><ul><DeclutterOfferRules {...props} floorReady /></ul></QueryClientProvider>);
    expect(container.querySelector("[data-offer-floor]")).not.toBeNull();
  });
  it("DEC-380: HaulAwayOptInRow and ShipItRow draw the same skeleton", () => {
    for (const f of ["HaulAwayOptInRow", "ShipItRow"]) expect(readFileSync(`src/components/declutter/${f}.tsx`, "utf8")).toContain('data-row-skeleton=""');
  });

  const item = (id: string, cents: number) => ({ id, status: "live", title: id, current_price_cents: cents }) as unknown as DeclutterItem;
  it("DEC-374: bulk buttons say Lower prices and Sold elsewhere (ES too); Lower prices is hidden when every ticked listing is free", () => {
    expect(enDeclTop5["dt5.bulk.discount"]).toBe("Lower prices");
    expect(enDeclTop5["dt5.bulk.sold"]).toBe("Sold elsewhere");
    expect(enDeclTop5["dt5.bulk.soldTitle"]).toBe("Sold somewhere else? ({n})");
    expect(esDeclTop5["dt5.bulk.discount"]).toBe("Bajar precios");
    expect(esDeclTop5["dt5.bulk.sold"]).toBe("Vendido en otro lugar");
    const a = wrap(<BulkBar items={[item("a", 0), item("b", 0)]} picked={new Set(["a", "b"])} onDone={vi.fn()} />);
    expect(a.container.querySelector('[data-bulk-action="discount"]')).toBeNull();
    expect(a.container.querySelector('[data-bulk-action="sold"]')).not.toBeNull();
    a.unmount();
    const b = wrap(<BulkBar items={[item("a", 0), item("b", 2000)]} picked={new Set(["a", "b"])} onDone={vi.fn()} />);
    expect(b.container.querySelector('[data-bulk-action="discount"]')).not.toBeNull();
  });

  it("DEC-378: away, week window and earnings words", () => {
    // FTUD-241 (12-11): away mode says what it does; FTUD-277: the week window is "Compared with the week before."
    expect(enDeclTop5["dt5.away.go"]).toBe("Pause while I'm away");
    expect(enDeclTop5["dt5.home.window"]).toBe("Compared with the week before.");
    expect(enDeclTop5["dt5.home.earnings"]).toBe("Sold for");
    expect(esDeclTop5["dt5.away.go"]).toBe("Pausar mientras esté fuera");
    expect(esDeclTop5["dt5.home.window"]).toBe("Comparado con la semana anterior.");
  });

  it("DEC-377: the settings entry names only sections that exist, and the index has a Meetup times chip", () => {
    expect(enDeclutter["decl.hv.settingsSub"]).toBe("Pickup addresses, safe meeting spots, meetup times, listing defaults (delivery, bundle discount) and notifications"); // FTUD-342: the page's own section names
    const page = readFileSync("src/pages/declutter/DeclutterSettingsPage.tsx", "utf8");
    expect(page).toContain('"Meetup times": "dsl.mt.title"');
    expect(page).toContain('name !== "Meetup times" || meetupOffered');
  });

  it("DEC-370: the sweep tells the seller when a sale starts and ends", () => {
    const sql = readFileSync("supabase/migrations/20261211210200_q5_30_shop_sale_notices.sql", "utf8");
    expect(sql).toContain("'Your sale is on'");
    expect(sql).toContain("'Your sale ended. Prices are back.'");
    expect(sql.match(/declutter_notify\(/g)?.length).toBe(2);
    expect(sql).toContain("'/declutter?tab=selling'");
  });
});
