/**
 * SHO-371 (fix queue 12-15, Shops audit 12-03): an item with options started on each list's first value even when that
 * combination was sold out ("Sold out." and no stepper), the dropdowns listed sold-out choices unmarked, and a stock
 * refusal left the stale counts on screen. Now it starts on the first combination that can be ordered, marks a choice
 * "(sold out)" when every combination with it and the other picks is sold out (still selectable), the sold-out line
 * names the combination, and the order sheet re-reads items and options after a refusal.
 *
 * @mutate src/components/shops/ShopOrderOptions.tsx |   const [picked, setPicked] = useState<string[]>(() => firstPick(options)); |   const [picked, setPicked] = useState<string[]>(() => options.option_names.map((_, i) => listValues(options, i)[0] ?? ""));
 * @mutate src/components/shops/ShopOrderSheet.tsx |       void qc.invalidateQueries({ queryKey: ["shops", "item-options", shopId] }); |
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ShopItem } from "@/lib/shops/items";
import type { ShopItemOptions } from "@/lib/shops/variants";
import ShopOrderOptions, { choiceSoldOut, firstPick } from "./ShopOrderOptions";

const v = (id: string, values: string[], stock: number | null) => ({ id, values, price_cents: 1200, stock_count: stock, active: true });
const OPTS: ShopItemOptions = {
  item_id: "i1",
  option_names: ["Size", "Scent"],
  variants: [
    v("a", ["Small", "Vanilla"], 0),
    v("b", ["Small", "Fig"], 0),
    v("c", ["Large", "Vanilla"], 3),
    v("d", ["Large", "Fig"], 0),
  ],
};
const ITEM = { id: "i1", title: "Candle" } as ShopItem;

describe("SHO-371: sold-out options", () => {
  it("starts on the first combination that can be ordered", () => {
    expect(firstPick(OPTS)).toEqual(["Large", "Vanilla"]);
    expect(firstPick({ ...OPTS, variants: OPTS.variants.map((x) => ({ ...x, stock_count: 0 })) })).toEqual(["Small", "Vanilla"]);
  });

  it("marks a choice sold out only when every combination with the other picks is", () => {
    expect(choiceSoldOut(OPTS, ["Large", "Vanilla"], 0, "Small")).toBe(true);
    expect(choiceSoldOut(OPTS, ["Large", "Vanilla"], 1, "Fig")).toBe(true);
    expect(choiceSoldOut(OPTS, ["Large", "Vanilla"], 0, "Large")).toBe(false);
  });

  it("opens on Large / Vanilla with a stepper, labels sold-out choices, and names the sold-out combination", () => {
    render(<ul><ShopOrderOptions item={ITEM} options={OPTS} qty={{}} maxPerLine={5} onQty={() => {}} /></ul>);
    expect(screen.getByRole("group", { name: /Candle \(Large \/ Vanilla\)/ })).toBeTruthy();
    const size = screen.getByLabelText(/Size/) as HTMLSelectElement;
    expect([...size.options].map((o) => o.textContent)).toEqual(["Small (sold out)", "Large"]);
    fireEvent.change(size, { target: { value: "Small" } });
    expect(screen.getByText("Sold out in Small / Vanilla. Pick another choice.")).toBeTruthy();
  });

  it("the order sheet re-reads items and options after a refusal", () => {
    const sheet = readFileSync(resolve(__dirname, "ShopOrderSheet.tsx"), "utf8");
    expect(sheet).toContain('void qc.invalidateQueries({ queryKey: ["shops", "items", shopId] });');
    expect(sheet).toContain('void qc.invalidateQueries({ queryKey: ["shops", "item-options", shopId] });');
  });
});
