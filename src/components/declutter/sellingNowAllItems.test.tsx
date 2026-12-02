/**
 * Walk 3 (12-01), a member's profile > "Selling now": the row stopped at fetchSellerItems' 12 and printed 12, while
 * the same seller's item page said "18 more items" (and 12 for a seller with 235). A full first page now asks for the
 * real count, and "See all" loads the rest a page at a time ("Show more" while more remain).
 *
 * @mutate src/components/declutter/SellingNowRow.tsx |   const count = full && typeof total.data === "number" ? Math.max(total.data - inSale.size, loaded) : loaded; |   const count = loaded;
 * @mutate src/components/declutter/SellingNowRow.tsx |     enabled: on && full && all,\n |     enabled: false,\n
 * @mutate src/components/declutter/SellingNowRow.tsx | getNextPageParam: (last) => (last.items.length >= SELLER_ITEMS_MORE ? last.from + SELLER_ITEMS_MORE : undefined), | getNextPageParam: () => undefined,
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ total: 18, pageReads: [] as number[], photoReads: [] as number[] }));
const item = (n: number) => ({ id: `i${n}`, title: `Lamp ${n}`, category: "home", current_price_cents: 500 });
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => item(from + k));

vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k === "declutter" }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchSellerItems: async () => range(1, Math.min(12, state.total)),
  fetchSellerListedCount: async () => state.total,
  fetchSellerItemsPage: async (_seller: string, from: number) => {
    state.pageReads.push(from);
    return range(from + 1, Math.min(from + 24, state.total));
  },
  fetchPhotos: async (ids: string[]) => { state.photoReads.push(ids.length); return []; },
}));

const { SellingNowRow } = await import("./SellingNowRow");

const show = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><SellingNowRow sellerId="s1" /></MemoryRouter></QueryClientProvider>);
};
const links = () => screen.getAllByRole("link").length;

describe("walk 3: Selling now shows every item the seller has, and the real count", () => {
  afterEach(() => {
    cleanup();
    state.total = 18;
    state.pageReads = [];
    state.photoReads = [];
  });

  it("a seller with 18 reads 'Selling now · 18', and See all shows all 18", async () => {
    show();
    expect(await screen.findByText("Selling now · 18")).toBeTruthy();
    expect(links()).toBe(2);
    expect(state.pageReads).toEqual([]); // nothing more is read until the member asks
    fireEvent.click(screen.getByRole("button", { name: "See all" }));
    await waitFor(() => expect(links()).toBe(18));
    expect(state.pageReads).toEqual([12]);
    expect(screen.queryByTestId("selling-now-more")).toBeNull();
    expect(screen.getByText("Lamp 18")).toBeTruthy();
  });

  it("a seller with 40 gets 'Show more' until the last page is in, each page with its own photo read", async () => {
    state.total = 40;
    show();
    expect(await screen.findByText("Selling now · 40")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See all" }));
    await waitFor(() => expect(links()).toBe(36));
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    // Every item is in AND the button is gone: one wait on both, so it cannot pass before the last page lands.
    await waitFor(() => {
      expect(links()).toBe(40);
      expect(screen.queryByTestId("selling-now-more")).toBeNull();
    });
    expect(state.pageReads).toEqual([12, 36]);
    expect(Math.max(...state.photoReads)).toBeLessThanOrEqual(24);
  });

  it("a seller with fewer than a page asks for nothing more", async () => {
    state.total = 3;
    show();
    expect(await screen.findByText("Selling now · 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See all" }));
    await waitFor(() => expect(links()).toBe(3));
    expect(state.pageReads).toEqual([]);
  });
});
