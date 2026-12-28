/**
 * 20261228060557: the seller's own item with no saved pickup answers with no row. The edit form waits while its private
 * row is missing (useSellFlowState), so "no row" must reach it as an error, never as an empty answer.
 */
// @mutate src/lib/declutter/itemPrivateRow.ts | if (!row) throw new Error("item_not_found"); | void 0;
// @mutate src/components/declutter/useSellFlowState.ts | queryFn: () => itemPrivateRow(itemId!) | queryFn: () => fetchMyItemPrivate(itemId!)
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";
const api = vi.hoisted(() => ({ row: null as unknown }));
vi.mock("@/lib/declutter/api", () => ({ fetchMyItemPrivate: async () => api.row }));
import { itemPrivateRow } from "./itemPrivateRow";

describe("a listing's private row, for the screens that need it", () => {
  it("no row is an error; a row is the row", async () => {
    api.row = null;
    await expect(itemPrivateRow("i1")).rejects.toThrow("item_not_found");
    api.row = { floor_price_cents: 500 };
    await expect(itemPrivateRow("i1")).resolves.toEqual({ floor_price_cents: 500 });
  });
  it.each(["src/components/declutter/useSellFlowState.ts", "src/components/declutter/DeclutterOfferRules.tsx"])("%s reads it here", (f) => {
    const code = blankComments(readFileSync(f, "utf8"));
    expect(code.length).toBeGreaterThan(1000);
    expect(code).toContain("itemPrivateRow(itemId");
    expect(code).not.toContain("fetchMyItemPrivate");
  });
});
