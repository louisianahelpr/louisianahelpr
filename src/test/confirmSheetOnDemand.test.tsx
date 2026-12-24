/**
 * Q178 (12-22): the item page and the Selling tab draw their first screen without Declutter's shared "are you sure?"
 * sheet (~14 KB gz with the dialog primitives). The screens those two draw first take ConfirmSheet from
 * ConfirmSheetOnDemand.tsx, which fetches it once the page has settled or on the first open.
 *
 * @mutate src/components/declutter/DeclutterYourOffer.tsx | from "./ConfirmSheetOnDemand" | from "./DeclutterConfirmSheet"
 * @mutate src/components/declutter/ShopSaleCard.tsx | from "./ConfirmSheetOnDemand" | from "./DeclutterConfirmSheet"
 * @mutate src/components/declutter/ConfirmSheetOnDemand.tsx |   if (!used) return null;\n | \n
 */
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const loads = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/pageSettled", async (real) => ({ ...(await real<object>()), whenPageSettled: () => () => {} }));
vi.mock("@/components/declutter/DeclutterConfirmSheet", async (real) => {
  loads.n += 1;
  return await real<object>();
});
import { ConfirmSheet } from "@/components/declutter/ConfirmSheetOnDemand";
import { blankComments } from "./helpers/blankNonCode";

afterEach(cleanup);

const FIRST_SCREEN = [
  "AwayMode", "BulkActions", "DeclutterBundleRequests", "DeclutterMyListingsView", "DeclutterOffersSection", "DeclutterSalesWaiting",
  "DeclutterTakenDown", "DeclutterTradeOffers", "DeclutterYourOffer", "SaverOffer", "ShopSaleCard",
];

describe("Declutter's confirm sheet is fetched on demand (Q178)", () => {
  it.each(FIRST_SCREEN)("%s takes it from ConfirmSheetOnDemand", (name) => {
    const src = blankComments(readFileSync(`src/components/declutter/${name}.tsx`, "utf8"));
    expect(src.length, name).toBeGreaterThan(4000);
    expect(src).toContain('from "./ConfirmSheetOnDemand"');
    expect(src).not.toMatch(/from "\.\/DeclutterConfirmSheet"/);
  });

  it("closed, it draws and fetches nothing; the first open shows the sheet; closing takes it away", async () => {
    const sheet = (open: boolean) => (
      <ConfirmSheet open={open} title="End your sale?" confirmLabel="End sale" onConfirm={() => {}} onClose={() => {}}>Prices go back.</ConfirmSheet>
    );
    const view = render(sheet(false));
    await new Promise((r) => setTimeout(r, 20));
    expect(loads.n).toBe(0);
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(sheet(true));
    expect(await screen.findByRole("button", { name: "End sale" })).toBeTruthy();
    expect(loads.n).toBe(1);
    view.rerender(sheet(false));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
