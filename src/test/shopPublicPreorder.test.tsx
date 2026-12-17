/**
 * SHO-375 (Shops deep audit 12-03, lane sho-05): a signed-out visitor sees that an item is a preorder. shops_public_shop
 * (restated in 20261217021244) carries each item's 'preorder', and the public card and item sheet show the same
 * "Preorder · ready by" and goal lines a member sees.
 *
 * @mutate src/components/shops/PublicShopItemSheet.tsx |                 {item.preorder ? ( |                 {false ? (
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import PublicShopItemSheet from "@/components/shops/PublicShopItemSheet";
import type { PublicShop } from "@/lib/shops/publicShop";

const item = {
  id: "p1", kind: "home_food", subtype: "baked_goods", status: "live", title: "King cake", description: "", price_cents: 3000,
  lead_time_days: 1, stock_count: null, home_kitchen: true, photos: [], has_options: false,
  preorder: { item_id: "p1", ready_by: "2099-01-06", goal: 20, goal_by: "2099-01-01", cap: null, ordered: 12,
    goal_met: false, goal_missed: false, moved: false, open: true },
} as unknown as PublicShop["items"][number];

describe("SHO-375", () => {
  it("the public item sheet says it's a preorder, with the goal", () => {
    render(<MemoryRouter><PublicShopItemSheet item={item} signupTo="/signup" onClose={() => undefined} /></MemoryRouter>);
    const line = screen.getByTestId("shop-item-preorder-line");
    expect(line.textContent).toContain("Preorder · ready by Jan 6");
    expect(line.textContent).toContain("12 of 20 ordered");
  });
  it("the public read carries the preorder and the page passes it to the cards", () => {
    const mig = effectiveDefs(resolve("supabase/migrations")).get("shops_public_shop")!.stmt; // its NEWEST definition
    expect(mig).toContain("'preorder', CASE WHEN i.preorder_ready_by IS NULL THEN NULL ELSE jsonb_build_object(");
    expect(readFileSync("src/components/shops/PublicShopView.tsx", "utf8")).toContain("preorders={preorders}");
  });
});
