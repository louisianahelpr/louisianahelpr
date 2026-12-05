/**
 * Fix queue 12-03, packet Q1-12, FTU-1762 (the in-page half): after the giver taps Pick, the giver's panel must show
 * the picked state at once, not "Your free item is up" (the finding saw it still there 4 s later, before any reload).
 *
 * Root cause, traced: a cold load of /declutter/item/:id starts the item read from the entry
 * (src/boot/declutterItemPrefetch.ts) and fetchItem takes that answer ONCE, on the first call (itemPrefetchTake.ts).
 * When the page already had the item without calling fetchItem (a copy restored from the last visit, fresh by its old
 * time), the first call was the refetch Pick's invalidate starts, and it was handed the boot answer from page load:
 * still "live". Now a queryFn passes bootRead(ctx), so a query that already has data never takes the hand-over, and
 * any server read spends it.
 *
 * Real fetchItem, real FreeRequestsForGiver (the Pick button and its confirm), real SellerListingPanel, real
 * sellerStatusLabel; the Supabase client is a small in-memory server. The panel below mirrors DeclutterItemView's
 * three seller rows, and the last test holds DeclutterItemView, DeclutterItemPage and useSellFlowState to bootRead.
 *
 * @mutate src/components/declutter/DeclutterItemView.tsx | queryFn: (ctx) => fetchItem(itemId, bootRead(ctx)), enabled: validId | queryFn: () => fetchItem(itemId), enabled: validId
 * @mutate src/lib/declutter/itemPrefetchTake.ts |   return { handOver: client.getQueryData(queryKey) === undefined }; |   return { handOver: true };
 * @mutate src/lib/declutter/api.ts |   if (read.handOver !== false) {\n    const prefetched | {\n    const prefetched
 * @mutate src/lib/declutter/api.ts |   spendItemPrefetch(itemId, "item");\n | \n
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, dehydrate, hydrate, useQuery } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { Suspense } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const ITEM_ID = "11111111-1111-4111-8111-111111111111";
const GIVER = "giver-1";

const h = vi.hoisted(() => ({
  server: {
    item: null as Record<string, unknown> | null,
    asks: [] as Record<string, unknown>[],
    itemReads: 0,
  },
}));

vi.mock("@/integrations/supabase/client", () => {
  const answer = <T,>(v: T) => Object.assign(Promise.resolve(v), { abortSignal: () => Promise.resolve(v) });
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: { user: { id: GIVER } } } }),
        getUser: async () => ({ data: { user: { id: GIVER } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              h.server.itemReads += 1;
              return { data: h.server.item ? { ...h.server.item } : null, error: null };
            },
          }),
          in: () => ({ order: async () => ({ data: [], error: null }) }),
        }),
      }),
      rpc: (name: string) => {
        if (name === "declutter_free_requests_for_item") return answer({ data: h.server.asks.map((a) => ({ ...a })), error: null });
        if (name === "declutter_pick_free_request") {
          // The server's pick (20261120184430): the ask is picked, the others closed, the item reserved.
          h.server.asks = [];
          if (h.server.item) h.server.item = { ...h.server.item, status: "reserved" };
          return answer({ data: "line-1", error: null });
        }
        return answer({ data: null, error: null });
      },
      functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
    },
  };
});
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: GIVER }, profile: {}, isLoading: false, loading: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

import { fetchItem, type DeclutterItem } from "@/lib/declutter/api";
import { bootRead } from "@/lib/declutter/itemPrefetchTake";
import { FreeRequestsForGiver } from "@/components/declutter/DeclutterFreeClaim";
import { SellerListingPanel } from "@/components/declutter/DeclutterManageListing";
import { sellerStatusLabel } from "@/components/declutter/declutterUi";
import { markRestoredQueriesStale } from "@/components/QueryCacheHydrator";
import { t } from "@/lib/i18n/language";

const LIVE = {
  id: ITEM_ID, seller_id: GIVER, title: "Lamp", status: "live", price_cents: 0, current_price_cents: 0, porch_ok: true,
  category: "home", condition: 4, area_label: null, live_at: null,
};
const ELI = { request_id: "r1", display_name: "Eli H.", avg_rating: 5, review_count: 1, pickup_at: null, pickup_count: 0 };

/** DeclutterItemView's three seller rows (lines "The Free change" to "Your listing: ..."), with its item query. */
function GiverPanel() {
  const q = useQuery({ queryKey: ["declutter", "item", ITEM_ID], queryFn: (ctx) => fetchItem(ITEM_ID, bootRead(ctx)) });
  const it = q.data;
  if (!it) return null;
  const free = it.current_price_cents === 0;
  return (
    <Suspense fallback={null}>
      {it.status === "live" && free && <FreeRequestsForGiver item={it} />}
      {(it.status === "live" || it.status === "paused") && <SellerListingPanel item={it} coverUrl={null} />}
      {it.status !== "live" && it.status !== "paused" && <p data-picked="">{t("decl.yourListing", { status: sellerStatusLabel(it) })}</p>}
    </Suspense>
  );
}

/** The entry's item-page read (src/boot/declutterItemPrefetch.ts), as it sits on window for fetchItem to take once. */
function bootSlot(item: Record<string, unknown>) {
  (window as unknown as Record<string, unknown>).__lhDeclutterItemPrefetch = {
    at: Date.now(), userId: GIVER, itemId: ITEM_ID, item: Promise.resolve([item]), photos: Promise.resolve([]),
  };
}

const show = (client: QueryClient) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><GiverPanel /></MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  h.server.item = { ...LIVE };
  h.server.asks = [{ ...ELI }];
  h.server.itemReads = 0;
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__lhDeclutterItemPrefetch;
});

describe("Q1-12 FTU-1762: Pick shows the picked state at once, and after a reload", () => {
  it("a giver who picks Eli H. sees 'Your listing: Claimed', never 'Your free item is up', on the same page and after a reload", async () => {
    // A cold load: the entry read the item ("live", before the pick) ...
    bootSlot(LIVE);
    // ... and the page already holds a copy (restored from the last visit, fresh by its old time), so its first
    // fetchItem call is the refetch the Pick starts.
    const before = new QueryClient();
    before.setQueryData(["declutter", "item", ITEM_ID], { ...LIVE }, { updatedAt: Date.now() - 5_000 });
    const snapshot = dehydrate(before);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    hydrate(client, snapshot);
    show(client);
    expect(await screen.findByText(t("lp.m.freeUp"))).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: t("free.pick") }));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: t("free.giveConfirm", { name: "Eli H." }) }));
    });
    const claimed = t("decl.yourListing", { status: t("decl.st.claimed") });
    await waitFor(() => expect(screen.getByText(claimed)).toBeTruthy(), { timeout: 4000 });
    expect(screen.queryByText(t("lp.m.freeUp")), "the giver's panel left with the item").toBeNull();
    expect(screen.queryByRole("button", { name: t("free.pick") }), "no Pick left").toBeNull();
    expect(h.server.itemReads, "the refetch asked the server").toBeGreaterThan(0);
    cleanup();

    // Reload: the persisted copy from before the pick comes back, and the reload's own entry read is the server's
    // (reserved). The restored copy is marked stale at once (QueryCacheHydrator), refetches, and never keeps "live".
    h.server.itemReads = 0;
    bootSlot(h.server.item as Record<string, unknown>);
    const reloaded = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    hydrate(reloaded, snapshot);
    markRestoredQueriesStale(reloaded, Date.now());
    show(reloaded);
    await waitFor(() => expect(screen.getByText(claimed)).toBeTruthy(), { timeout: 4000 });
    expect(screen.queryByText(t("lp.m.freeUp"))).toBeNull();
    expect((reloaded.getQueryData(["declutter", "item", ITEM_ID]) as DeclutterItem).status).toBe("reserved");
  });

  it("a query's first read still takes the boot answer (the cold-load speed-up stays), and a server read spends it", async () => {
    bootSlot({ ...LIVE, title: "From the entry" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    show(client);
    expect(await screen.findByText(t("lp.m.freeUp"))).toBeTruthy();
    expect((client.getQueryData(["declutter", "item", ITEM_ID]) as DeclutterItem).title).toBe("From the entry");
    expect(h.server.itemReads, "first read: no server ask").toBe(0);
    cleanup();
    // A fresh boot answer that a server read already overtook is never handed out after.
    bootSlot({ ...LIVE, title: "Stale entry" });
    expect((await fetchItem(ITEM_ID, { handOver: false }))?.title).toBe("Lamp");
    expect((await fetchItem(ITEM_ID))?.title, "spent by the server read").toBe("Lamp");
  });

  it("every item-page read of the item and its photos passes bootRead(ctx)", () => {
    const read = (f: string) => blankComments(readFileSync(resolve(__dirname, "../..", f), "utf8"));
    const files = ["components/declutter/DeclutterItemView.tsx", "pages/declutter/DeclutterItemPage.tsx", "components/declutter/useSellFlowState.ts"];
    let n = 0;
    for (const f of files) {
      const src = read(f);
      const calls = Array.from(src.matchAll(/queryFn: \(?(\w*)\)? => (fetchItem|fetchPhotos)\(([^)]*\)?)\)/g));
      expect(calls.length, f).toBeGreaterThan(1);
      for (const c of calls) expect(c[0], `${f}: ${c[0]}`).toMatch(/bootRead\(ctx\)/);
      n += calls.length;
    }
    expect(n).toBeGreaterThan(5);
  });
});
