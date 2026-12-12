/**
 * Fix queue 12-03, Q4-15: the sheet after listing (FTU-0851) and the Saved list under Buying (FTU-1058).
 *
 * @mutate src/components/declutter/ListedWhatNext.tsx |       primary={shareable |       primary={false
 * @mutate src/components/declutter/declutterLightActions.ts | export const SAVED_LIST_PATH = "/declutter?tab=buying#declutter-saved"; | export const SAVED_LIST_PATH = "/declutter?tab=buying";
 * @mutate src/components/declutter/DeclutterWatching.tsx |                 <ListingThumb row path={covers.get(item.id)} category={item.category} /> |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
const toastCalls: { msg: string; opts?: { action?: { label: string; onClick: () => void } } }[] = [];
vi.mock("sonner", () => ({ toast: Object.assign((msg: string, opts?: never) => { toastCalls.push({ msg, opts }); }, { success: () => {}, error: () => {} }) }));
const items: Record<string, Record<string, unknown>> = {};
vi.mock("@/lib/declutter/api", () => ({
  fetchItem: async (id: string) => items[id] ?? null,
  fetchItemDropState: async () => ({ sale_mode: "auction", last_price_drop_on: null }),
  fetchPhotos: async (ids: string[]) => ids.map((id, i) => ({ item_id: id, storage_path: `p/${id}.jpg`, position: 0, id: `ph${i}` })),
  fetchWatching: async () => ["w1"],
  fetchWatchedItems: async () => [{ id: "w1", title: "Brass lamp", status: "live", current_price_cents: 2000, category: "home_decor" }],
  fetchMyCart: async () => [],
  fetchWatchGone: async () => [],
  photoPublicUrl: (p: string) => `/photos/${p}`, photoCardUrl: (p: string) => `/photos/${p}`, CARD_PHOTO_PX: 480,
}));

import { ListedWhatNext } from "@/components/declutter/ListedWhatNext";
import { WatchingList } from "@/components/declutter/DeclutterWatching";
import { SAVED_LIST_PATH, toastWatching } from "@/components/declutter/declutterLightActions";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}{l.search}</p>;
}
function withQuery(el: ReactNode, entry: { pathname: string; search?: string; hash?: string; state?: unknown }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes><Route path="*" element={<>{el}<Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); toastCalls.length = 0; window.location.hash = ""; });

describe("FTU-0851: after posting, sharing leads", () => {
  it("FTU-0851: a live listing's main button is Share to Facebook, with List another item and Preview as a text link", async () => {
    items.live1 = { id: "live1", title: "Lamp", status: "live", current_price_cents: 2000, category: "home_decor", area_label: "Mid-City" };
    withQuery(<ListedWhatNext />, { pathname: "/declutter", search: "?tab=selling", state: { justListed: { itemId: "live1", status: "live" } } });
    const sheet = await screen.findByTestId("what-next-sheet");
    const fb = screen.getAllByRole("button", { name: "Share to Facebook" });
    expect(fb).toHaveLength(1);
    expect(fb[0].closest("[data-share-row]")).toBeNull();
    expect(sheet.querySelector("[data-listed-preview]")?.textContent).toBe("Preview");
    fireEvent.click(screen.getByRole("button", { name: "List another item" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(SELL_START_PATH));
  });

  it("FTU-0851: a listing in review keeps Preview as the main button and shows no sharing", async () => {
    items.rev1 = { id: "rev1", title: "Lamp", status: "pending_review", current_price_cents: 2000, category: "home_decor" };
    withQuery(<ListedWhatNext />, { pathname: "/declutter", search: "?tab=selling", state: { justListed: { itemId: "rev1", status: "pending_review" } } });
    await screen.findByTestId("what-next-sheet");
    expect(screen.queryByRole("button", { name: "Share to Facebook" })).toBeNull();
    // VD-6 (owner 12-11): "List another item" shows for a listing held for a check too.
    expect(screen.getByRole("button", { name: "List another item" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/declutter/item/rev1?preview=buyer"));
  });
});

describe("FTU-1058: Saved items are easy to find again", () => {
  it("FTU-1058: the heart's See it goes straight to the Saved list", () => {
    const go = vi.fn();
    toastWatching(go);
    toastCalls[0].opts?.action?.onClick();
    expect(go).toHaveBeenCalledWith("/declutter?tab=buying#declutter-saved");
    expect(SAVED_LIST_PATH).toBe("/declutter?tab=buying#declutter-saved");
  });

  it("FTU-1058: the Saved list has the anchor, scrolls to it on #declutter-saved, and each row has its photo", async () => {
    window.location.hash = "#declutter-saved";
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    withQuery(<WatchingList />, { pathname: "/declutter", search: "?tab=buying", hash: "#declutter-saved" });
    const row = await screen.findByText("Brass lamp");
    expect(document.getElementById("declutter-saved")?.getAttribute("data-watching")).toBe("");
    const thumb = row.closest("a")?.querySelector("[data-listing-thumb]");
    expect(thumb).toBeTruthy();
    await waitFor(() => expect(thumb?.querySelector("img")).toBeTruthy());
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
  });
});
