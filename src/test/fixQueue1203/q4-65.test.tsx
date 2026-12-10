/**
 * Fix queue 12-03, Q4-65 (Declutter: Selling tab and seller tools). One test per finding, tagged with its id; the
 * copy-only findings each check their new words in both languages.
 *
 * @mutate src/components/declutter/myItemsQuery.ts | new Set(["reserved", "sold", "completed"]) | new Set(["sold", "completed"])
 * @mutate src/components/declutter/myItemsQuery.ts | new Set(["withdrawn", "sold_elsewhere", "removed", "rejected"]) | new Set(["withdrawn", "sold_elsewhere"])
 * @mutate src/components/declutter/DeclutterTakenDown.tsx | : item.status === "removed" ? t("dsl.hist.removed") | : false ? t("dsl.hist.removed")
 * @mutate src/components/declutter/DeclutterHomeView.tsx |  destructive={asking?.status === "draft"} |
 * @mutate src/components/declutter/DeclutterManageListing.tsx | <span className="block text-ds-13 text-muted-foreground">{t("lp.m.takeDownBody")}</span> |
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { isListingsRow, PAST_LISTING } from "@/components/declutter/myItemsQuery";
import { TakenDownSection } from "@/components/declutter/DeclutterTakenDown";
import type { DeclutterItem } from "@/lib/declutter/api";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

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
    expect(screen.getByText("Taken down after a report. Open it to see why.")).toBeTruthy();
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
    expect(enListingParts["lp.m.takeDownBody"]).toBe("Off Declutter now. It stays in your Selling history.");
    expect(enListingParts["lp.m.tDelete"]).toBe("Take this listing down?");
    expect(enListingParts["lp.m.tDeleted"]).toBe("Taken down. {title} is under History in Selling if you want it back.");
    expect(enListingParts["lp.m.pRaise"]).toContain("Take it down and post it again.");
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
    expect(src("src/components/declutter/DeclutterHomeView.tsx")).toMatch(/testId="declutter-take-down" destructive=\{asking\?\.status === "draft"\}/);
  });

  it("FTU-1190: the lowest price note and Answer offers for me say lower offers get countered at it", () => {
    expect(enListingParts["lp.m.lowestNote"]).toBe("Only you see this, unless Answer offers for me is on: then lower offers are countered at this price.");
    expect(enListingParts["lp.or.autoLine"]).toBe("Offers at or above your lowest price are accepted at once. Lower offers get a counter at your lowest price, so those buyers see it.");
    expect(esListingParts["lp.m.lowestNote"]).toContain("Responder ofertas por mí");
    expect(esListingParts["lp.or.autoLine"]).toContain("contraoferta con su precio más bajo");
  });
});
