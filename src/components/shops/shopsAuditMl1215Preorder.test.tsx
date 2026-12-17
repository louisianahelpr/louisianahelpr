/**
 * Shops deep audit 12-03, Medium/Low lane ml-sho-04 (owner 12-15), SHO-146: the preorder settings' saved toast says
 * "now" only for a listed item, and Change / Turn off are disabled while buyers' orders are in (the server would refuse
 * them, preorder_running); the line under them says why.
 *
 * @mutate src/components/shops/ShopItemPreorderEditor.tsx |         : item.status === "live" ? wordInLang("sed.po.toastSaved" |         : true ? wordInLang("sed.po.toastSaved"
 * @mutate src/components/shops/ShopItemPreorderEditor.tsx |   const running = !!current && !ended && current.ordered > 0; |   const running = false;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { ItemPreorder } from "@/lib/shops/preorders";

const invoke = vi.hoisted(() => vi.fn(async (_fn: string, _opts: { body: Record<string, unknown> }) =>
  ({ data: { result: "cancelled", refund_cents: 2081 } as Record<string, unknown>, error: null as unknown })));
const rpc = vi.hoisted(() => vi.fn(async (_name: string, _args?: Record<string, unknown>) => ({ data: null as unknown, error: null as unknown })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke }, rpc } }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, description, primaryLabel, onPrimary }: {
    open: boolean; title: string; description?: string; primaryLabel: string; onPrimary: (e: { preventDefault: () => void }) => void;
  }) => (open ? (
    <div role="dialog" aria-label={title}>
      <p>{description}</p>
      <button type="button" onClick={() => onPrimary({ preventDefault: () => undefined })}>{`confirm ${primaryLabel}`}</button>
    </div>
  ) : null),
}));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, onChange }: { id?: string; onChange: (v: string) => void }) => (
    <input aria-label={`date ${id ?? ""}`} onChange={(e) => onChange(e.target.value)} />
  ),
}));
const handover = vi.hoisted(() => ({ fetchHandovers: vi.fn(async () => new Map()) }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
const pre = vi.hoisted(() => ({ fetchItemPreorders: vi.fn(async () => new Map<string, ItemPreorder>()) }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), ...pre }));

import ShopItemPreorderEditor from "./ShopItemPreorderEditor";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const ITEM = {
  id: "i1", kind: "made", subtype: "crafts", status: "live", title: "King cake", description: "", price_cents: 2000,
  lead_time_days: 1, stock_count: null, home_kitchen: false, photos: [],
} as unknown as ShopItem;
const PRE: ItemPreorder = {
  item_id: "i1", ready_by: "2027-12-15", goal: 20, goal_by: "2027-12-01", cap: 30, ordered: 12, // (train) dates kept ahead of today
  goal_met: false, goal_missed: false, moved: false, open: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  pre.fetchItemPreorders.mockResolvedValue(new Map());
  handover.fetchHandovers.mockResolvedValue(new Map());
});

describe("SHO-146: the preorder toast and the locked buttons", () => {
  it.each([["live", "Preorder saved. Buyers can preorder it now."], ["draft", "Preorder saved. Buyers can preorder it once the item is listed."],
    ["pending_review", "Preorder saved. Buyers can preorder it once the item is listed."]])("a %s item: %s", async (status, words) => {
    wrap(<ShopItemPreorderEditor shopId="sh1" item={{ ...ITEM, status } as ShopItem} hasOptions={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Sell as a preorder" }));
    fireEvent.change(screen.getAllByLabelText(/^date /)[0], { target: { value: "2026-12-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Save preorder" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(words));
  });

  it("with orders in, Change and Turn off are disabled; with none, they work", async () => {
    pre.fetchItemPreorders.mockResolvedValue(new Map([["i1", PRE]]));
    const { unmount } = wrap(<ShopItemPreorderEditor shopId="sh1" item={ITEM} hasOptions={false} />);
    expect((await screen.findByRole("button", { name: "Change" })).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Turn off" }).hasAttribute("disabled")).toBe(true);
    unmount();
    pre.fetchItemPreorders.mockResolvedValue(new Map([["i1", { ...PRE, ordered: 0 }]]));
    wrap(<ShopItemPreorderEditor shopId="sh1" item={ITEM} hasOptions={false} />);
    expect((await screen.findByRole("button", { name: "Change" })).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Turn off" }).hasAttribute("disabled")).toBe(false);
  });
});
