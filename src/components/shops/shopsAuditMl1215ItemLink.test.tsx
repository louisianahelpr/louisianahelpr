/**
 * Shops deep audit 12-03, SHO-149 (lane ml-sho-04): a follower's "New from <shop>" notice links
 * /shops/<shop>?item=<item> (migration 20261216022817, PGlite src/test/pglite/shopsFollowerNoticeOpensItem.pglite.mjs),
 * and the member shop page (ShopItemsList) opens that item's sheet (the shared link: shopsAuditMl1215Public.test.tsx).
 * The owner's "Listed on your shop." toast has "See it", to the same link.
 *
 * @mutate src/components/shops/ShopItemsList.tsx |     if (live.some((i) => i.id === itemParam)) setOpenId(itemParam); |     void 0;
 * @mutate src/components/shops/ShopItemsSection.tsx |             shopId={shopId}\n |
 * @mutate src/components/shops/ShopItemEditor.tsx | onClick: () => navigate(`/shops/${shopId}?item=${id}`) | onClick: () => navigate(`/shops/${shopId}`)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ShopItem } from "@/lib/shops/items";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/DatePickerField", () => ({ DatePickerField: () => <span>date</span> }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
vi.mock("./ShopReport", () => ({ ShopReportItem: () => null, default: () => null }));

import ShopItemsList from "./ShopItemsList";
import { ShopCartProvider } from "./shopCart";

const item = (id: string, title: string) => ({
  id, shop_id: "s1", kind: "made", subtype: "candles", status: "live", title, description: `${title} words.`, price_cents: 2000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [],
}) as unknown as ShopItem;

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

function member(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <ShopCartProvider>
          <ShopItemsList shopId="s1" reportable orderable />
        </ShopCartProvider>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  items.fetchShopItems.mockResolvedValue([item("a", "Fig candle"), item("b", "Tea towel")]);
});

describe("SHO-149: ?item= opens the new item", () => {
  it("member page: the linked item's sheet opens; closing it drops ?item=", async () => {
    member("/shops/s1?item=b");
    const sheet = await screen.findByTestId("shop-item-sheet");
    expect(within(sheet).getByText("Tea towel words.")).toBeTruthy();
    fireEvent.keyDown(sheet, { key: "Escape" });
    await vi.waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/shops/s1"));
  });

  it("member page: no ?item=, or an item that isn't live here, opens nothing", async () => {
    member("/shops/s1?item=zzz");
    await screen.findByRole("button", { name: "Fig candle" });
    expect(screen.queryByTestId("shop-item-sheet")).toBeNull();
  });

  it("the owner's publish toast has See it, to the item's link (the section passes its shop id)", () => {
    expect(blankComments(readFileSync(resolve(__dirname, "ShopItemsSection.tsx"), "utf8"))).toMatch(/<ShopItemEditor\s+shopId=\{shopId\}/);
    const src = blankComments(readFileSync(resolve(__dirname, "ShopItemEditor.tsx"), "utf8"));
    expect(src).toMatch(/toast\.success\(wordInLang\("sed\.ie\.listed", "Listed on your shop\."\), shopId \? \{ action: \{ label: wordInLang\("sed\.ie\.seeIt", "See it"\), onClick: \(\) => navigate\(`\/shops\/\$\{shopId\}\?item=\$\{id\}`\) \} \} : undefined\);/);
  });
});
