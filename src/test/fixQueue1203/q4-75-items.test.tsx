/**
 * Fix queue 12-03, packet Q4-75, the items section (ShopItemsSection) half:
 *
 * SHO-122  unsaved option lists or preorder settings count as unsaved edits for Edit my shop (useReportUnsaved), so the
 *          back arrow and the main Save ask instead of dropping them.
 * SHO-127  `startEditing` opens that item's editor alone (its own screen), with the list's heading and daily limit gone.
 * SHO-128  a new item's editor paints at once, without waiting for the item list or the option lists.
 *
 * @mutate src/components/shops/ShopItemsSection.tsx |   useReportUnsaved(t("sed.it.optionsUnsaved"), optionsDirty); |
 * @mutate src/components/shops/ShopItemsSection.tsx |       {listLoading && editing !== "new" ? ( |       {listLoading ? (
 * @mutate src/components/shops/ShopItemsSection.tsx |   const ownScreen = startAdding \|\| !!startEditing; |   const ownScreen = startAdding;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })) } }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/shops/ShopDailyCap", () => ({ default: () => <p data-testid="stub-cap" /> }));
vi.mock("@/components/shops/ShopItemEditor", () => ({
  default: ({ item, beforePublish }: { item: { id: string } | null; beforePublish?: ReactNode }) => (
    <div data-testid="stub-editor" data-item={item?.id ?? "new"}>{beforePublish}</div>
  ),
}));
vi.mock("@/components/shops/ShopItemOptionsEditor", () => ({
  default: ({ onDirtyChange }: { onDirtyChange: (d: boolean) => void }) => (
    <button type="button" onClick={() => onDirtyChange(true)}>Type an option</button>
  ),
}));
vi.mock("@/components/shops/ShopItemPreorderEditor", () => ({
  default: ({ onDirtyChange }: { onDirtyChange: (d: boolean) => void }) => (
    <button type="button" onClick={() => onDirtyChange(true)}>Type a preorder</button>
  ),
}));
const reads = vi.hoisted(() => ({
  items: vi.fn(async () => [{ id: "i1", title: "Kolaches", status: "live", kind: "made", price_cents: 1200 }] as unknown[]),
  options: vi.fn(async () => new Set<string>()),
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: reads.items }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: reads.options }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Set<string>() }));

import ShopItemsSection from "@/components/shops/ShopItemsSection";
import { UnsavedSectionsProvider } from "@/components/shops/unsavedSections";

function renderSection(props: Partial<Parameters<typeof ShopItemsSection>[0]>, onChange = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <UnsavedSectionsProvider onChange={onChange}>
          <ShopItemsSection shopId="s1" ownerId="u1" {...props} />
        </UnsavedSectionsProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onChange;
}

beforeEach(() => {
  vi.clearAllMocks();
  reads.items.mockResolvedValue([{ id: "i1", title: "Kolaches", status: "live", kind: "made", price_cents: 1200 }]);
  reads.options.mockResolvedValue(new Set<string>());
});

describe("Q4-75 items section", () => {
  it("SHO-128: a new item's editor shows while the item list and option lists are still loading", () => {
    reads.items.mockReturnValue(new Promise(() => {}));
    reads.options.mockReturnValue(new Promise(() => {}));
    renderSection({ startAdding: true });
    expect(screen.getByTestId("stub-editor").getAttribute("data-item")).toBe("new");
    expect(screen.queryByRole("status", { name: /Loading your items/i })).toBeNull();
  });

  it("SHO-127: startEditing opens that item's editor alone, without the list heading or daily limit", async () => {
    const titles: string[] = [];
    renderSection({ startEditing: "i1", onTitle: (x) => titles.push(x) });
    await waitFor(() => expect(screen.getByTestId("stub-editor").getAttribute("data-item")).toBe("i1"));
    expect(screen.queryByTestId("stub-cap")).toBeNull();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(titles).toContain("Edit item");
  });

  it("SHO-122: typed options or preorder settings not saved yet are reported as unsaved to the page", async () => {
    const onChange = renderSection({ startEditing: "i1" });
    fireEvent.click(await screen.findByRole("button", { name: "Type an option" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(["Item options"]));
    fireEvent.click(screen.getByRole("button", { name: "Type a preorder" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(["Item options", "Preorder"]));
  });
});
