/**
 * Declutter deep-audit fixes, lane 12-13 (browse, saved searches, item page, sell form). One block per finding id.
 *
 * DEC-330: on a saved draft, uploaded photos had only Remove; Make cover and drag worked only for photos still on the
 * device. Uploaded tiles now carry Make cover and drag, saved by declutter_set_photo_order (20261213071322; backend
 * proof src/test/pglite/declutterSetPhotoOrder.pglite.mjs, 3x replay, NEW_MIGRATION=skip RED, and RED with the
 * constraint left non-deferrable).
 *
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx | onClick={() => onReorderUploaded(i, 0)} | onClick={() => {}}
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx |   const reorderUp = useHeldPhotoReorder(uploaded.length, onReorderUploaded, "uploaded"); |   const reorderUp = useHeldPhotoReorder(uploaded.length, undefined, "uploaded");
 * @mutate src/components/declutter/useSellFlowState.ts |       await setPhotoOrder(itemId, next.map((p) => p.id)); |       void next;
 * @mutate supabase/migrations/20261213071322_declutter_set_photo_order.sql | UNIQUE (item_id, position) DEFERRABLE INITIALLY IMMEDIATE; | UNIQUE (item_id, position);
 *
 * DEC-065: "Seller delivers" on the item page had no price or range. ItemPickupBlock reads
 * declutter_item_seller_delivery_terms (20261213071635; proof src/test/pglite/declutterItemSellerDeliveryTerms.pglite.mjs)
 * and says "Seller delivers: $10 within 15 miles" (or "free within").
 *
 * @mutate src/components/declutter/ItemPickupBlock.tsx | title: terms.data ? sellerDeliveryTitle(terms.data) : handoverTitle(w), | title: handoverTitle(w),
 * @mutate src/components/declutter/ItemPickupBlock.tsx | enabled: sellerDelivers }); | enabled: false });
 *
 * DEC-311: a guest opening a shared moving sale (/u/<handle>) saw no sale. PublicProfileMovingSale now draws
 * GuestMovingSale for a guest, from declutter_public_moving_sale (20261213071636, anon only; proof
 * src/test/pglite/declutterPublicMovingSale.pglite.mjs): the sale's name, when it ends, its items, and Follow sale ->
 * sign-up and back.
 *
 * @mutate src/components/profile/publicProfile/PublicProfileMovingSale.tsx |         <GuestMovingSale handle={handle} /> |         {null}
 * @mutate src/components/declutter/GuestMovingSale.tsx | <Link to={`/signup?redirect=${back}`} data-guest-follow-sale=""> | <Link to="/signup" data-guest-follow-sale="">
 *
 * DEC-311 follow-up (lead 12-13): a guest is never told the move-out date, the day a stranger's house will be empty.
 * declutter_public_moving_sale no longer returns move_out_on (it still uses it to end the sale), fetchPublicMovingSale
 * drops it even from an older deployment, and GuestMovingSale's line is the start (if any) and the item count only.
 *
 * @mutate supabase/migrations/20261213071636_declutter_public_moving_sale.sql |     'sale_name', v_name, |     'move_out_on', v_date, 'sale_name', v_name,
 * @mutate src/lib/declutter/movingSale.ts |   return { saleName: s.sale_name ?? null, | return { moveOutOn: s.move_out_on, saleName: s.sale_name ?? null,
 * @mutate src/components/declutter/GuestMovingSale.tsx | {guestMovingSaleLine(sale.data.startsOn, sale.data.items.length, louisianaToday())} | {`Moving out Jan 10. ${sale.data.items.length} items for sale.`}
 * DEC-031 (the rest): a saved search's filters could not be changed, only deleted and saved again (resetting "N new").
 * Its sheet now has Edit filters (Browse with ?edit=<id>); there the pill is "Update saved search", which UPDATEs the
 * row's words, category, prices, distance and filters (authenticated holds UPDATE on them, prod 12-13) and keeps a
 * default name in step with the words.
 *
 * @mutate src/components/savedSearches/SaveSearchButton.tsx |   if (editing && !sameSearch(editing, | if (false && !sameSearch(editing,
 * @mutate src/lib/savedSearches.ts |     ...(renamed ? {} : { name: defaultName(d) }), |     ...{},
 * @mutate src/lib/savedSearches.ts |     ...(d.section === "declutter" ? extrasAsColumns(d.extras) : {}), |     ...{},
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | userId={userId} editId={params.get("edit")} | userId={userId} editId={null}
 * @mutate src/pages/profile/SavedSearchesTab.tsx | onClick={() => { const to = editFiltersPath(search); close(); navigate(to); }} | onClick={() => close()}
 *
 * @mutate src/lib/declutter/movingSale.ts |   if (!s \|\| !Array.isArray(s.items) \|\| s.items.length === 0) return null; |   return null;
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const h = vi.hoisted(() => ({
  ways: ["porch", "seller_delivery"] as string[],
  terms: { rate_cents: 1000, radius_miles: 15, free_over_cents: 5000 } as { rate_cents: number; radius_miles: number; free_over_cents: number | null } | null,
  termsCalls: 0,
  rpc: [] as { fn: string; args: unknown }[],
  rpcData: null as unknown,
  rows: [] as unknown[],
  updates: [] as { table: string; patch: unknown; eq: [string, unknown][] }[],
}));

/** A PostgREST chain: select reads h.rows; update records its patch and the eq filters, then answers one row. */
function chain(table: string) {
  const st = { patch: null as unknown, eq: [] as [string, unknown][] };
  const c: Record<string, unknown> = {
    select: () => c, order: () => c, limit: () => c,
    eq: (k: string, v: unknown) => { st.eq.push([k, v]); return c; },
    update: (p: unknown) => { st.patch = p; return c; },
    then: (ok: (r: unknown) => unknown) => {
      if (st.patch) h.updates.push({ table, patch: st.patch, eq: st.eq });
      return Promise.resolve(st.patch ? { data: [{ id: "s1" }], error: null } : { data: h.rows, error: null }).then(ok);
    },
  };
  return c;
}
vi.mock("@/lib/pageSettled", async (orig) => ({ ...(await orig<object>()), whenPageSettled: (cb: () => void) => { cb(); return () => {}; } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string, args: unknown) => { h.rpc.push({ fn, args }); return Promise.resolve({ data: h.rpcData, error: null }); },
    from: (table: string) => chain(table),
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://photos.test/${p}` } }) }) },
  },
}));

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchItemHandovers: async () => h.ways,
  fetchItemSellerDeliveryTerms: async () => { h.termsCalls++; return h.terms; },
  fetchItemShip: async () => null,
  fetchSellerCard: async () => null,
  fetchGuestSellerFirstName: async () => null,
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<object>()), fetchItemPickupWindows: async () => [] }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchItemPickupPlaces: async () => [] }));

import { SellPhotos } from "@/components/declutter/DeclutterSellPhotos";
import { ItemPickupBlock } from "@/components/declutter/ItemPickupBlock";
import { LONG_PRESS_MS } from "@/components/declutter/heldPhotoReorder";
import { GuestMovingSale } from "@/components/declutter/GuestMovingSale";
import { PublicProfileMovingSale } from "@/components/profile/publicProfile/PublicProfileMovingSale";
import { MemoryRouter } from "react-router-dom";
import { SaveSearchButton } from "@/components/savedSearches/SaveSearchButton";
import { editFiltersPath, type SavedSearch } from "@/lib/savedSearches";
import { fetchPublicMovingSale } from "@/lib/declutter/movingSale";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));
const photo = (n: number) => ({ id: `p${n}`, item_id: "i1", storage_path: `00000000-0000-4000-8000-000000000001/declutter/00000000-0000-4000-8000-000000000101/${n}.jpg`, position: n });

afterEach(() => {
  cleanup();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  vi.useRealTimers();
});

describe("DEC-330: uploaded photos on a draft can be made the cover and reordered", () => {
  const uploaded = [photo(0), photo(1), photo(2)];
  const draw = (onReorderUploaded = vi.fn()) => {
    render(<SellPhotos uploaded={uploaded} held={[]} onFiles={() => {}} onRemoveUploaded={() => {}} onRemoveHeld={() => {}} uploading={0} onReorderUploaded={onReorderUploaded} aiPanel={null} />);
    return onReorderUploaded;
  };
  const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-uploaded-index]")];

  it("every uploaded photo but the cover has Make cover, and it moves that photo to the front", () => {
    const onMove = draw();
    expect(tiles().length).toBe(3);
    expect(document.querySelectorAll("[data-uploaded-cover]").length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Make photo 3 the cover" }));
    expect(onMove).toHaveBeenCalledWith(2, 0);
    expect(screen.queryByRole("button", { name: "Make photo 1 the cover" })).toBeNull();
  });

  it("a finger held on an uploaded photo drags it onto another's place", () => {
    vi.useFakeTimers();
    const onMove = draw();
    (document as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = () => tiles()[2];
    fireEvent.pointerDown(tiles()[0], { button: 0, pointerType: "touch", clientX: 10, clientY: 10, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    expect(tiles()[0].hasAttribute("data-photo-dragging")).toBe(true);
    fireEvent.pointerMove(tiles()[0], { pointerType: "touch", clientX: 200, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(tiles()[0], { pointerType: "touch", clientX: 200, clientY: 10, pointerId: 1 });
    expect(onMove).toHaveBeenCalledWith(0, 2);
  });

  it("without the reorder handler (nothing to save to) uploaded tiles stay as before: Remove only", () => {
    render(<SellPhotos uploaded={uploaded} held={[]} onFiles={() => {}} onRemoveUploaded={() => {}} onRemoveHeld={() => {}} uploading={0} aiPanel={null} />);
    expect(document.querySelectorAll("[data-uploaded-cover]").length).toBe(0);
  });

  it("the one screen, a saved draft included, passes the reorder, and it saves the whole order through declutter_set_photo_order", () => {
    for (const f of ["src/components/declutter/SellOneScreen.tsx"]) {
      expect(read(f)).toContain("onReorderUploaded={(from, to) => void s.reorderUploaded(from, to)}");
    }
    const flow = read("src/components/declutter/useSellFlowState.ts");
    const fn = flow.slice(flow.indexOf("async function reorderUploaded("), flow.indexOf("async function notBlocking("));
    expect(fn.length).toBeGreaterThan(200);
    expect(fn).toContain("const next = moveTo(was, from, to);");
    expect(fn).toContain("await setPhotoOrder(itemId, next.map((p) => p.id));");
    expect(read("src/lib/declutter/api.ts")).toContain('supabase.rpc("declutter_set_photo_order", { p_item_id: itemId, p_photo_ids: photoIds })');
  });

  it("the newest declutter_set_photo_order is the seller's own draft or live item, every photo once, and the constraint defers", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
    const body = blankSqlComments(defs.get("declutter_set_photo_order")?.stmt ?? "").replace(/\s+/g, " ");
    expect(body.length).toBeGreaterThan(800);
    expect(body).toContain("WHERE i.id = p_item_id AND i.seller_id = v_uid FOR UPDATE;");
    expect(body).toContain("IF NOT FOUND OR v_status NOT IN ('draft', 'live', 'pending_review') THEN");
    expect(body).toContain("OR cardinality(p_photo_ids) <> v_have OR (SELECT count(DISTINCT x) FROM unnest(p_photo_ids) x) <> v_have");
    // The constraint is added once, by the migration that first made this function (DSE-09 restated only the function).
    const dir = resolve(__dirname, "../../supabase/migrations");
    const first = readdirSync(dir).find((f: string) => f.endsWith("_declutter_set_photo_order.sql"));
    const mig = blankSqlComments(readFileSync(resolve(dir, first ?? "missing"), "utf8")).replace(/\s+/g, " ");
    expect(mig).toContain("ADD CONSTRAINT declutter_item_photos_position_key UNIQUE (item_id, position) DEFERRABLE INITIALLY IMMEDIATE;");
    expect(mig).toContain("AND conrelid = 'public.declutter_item_photos'::regclass AND NOT condeferrable ) THEN");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.declutter_set_photo_order(uuid, uuid[]) FROM PUBLIC, anon;");
  });
});

describe("DEC-065: the item page says the seller's own delivery price and range", () => {
  const draw = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ItemPickupBlock itemId="i1" sellerId="s1" guest porchOk areaLabel="Lafayette" free={false} isSeller={false} showAddressNote={false} readTimes={false} />
      </QueryClientProvider>,
    );
  };
  const row = () => document.querySelector('[data-pickup-way="seller_delivery"]');

  it("a paid rate: 'Seller delivers: $10 within 15 miles', and the free-over amount under it", async () => {
    h.ways = ["porch", "seller_delivery"];
    h.terms = { rate_cents: 1000, radius_miles: 15, free_over_cents: 5000 };
    draw();
    await waitFor(() => expect(row()?.textContent).toContain("Seller delivers: $10 within 15 miles"));
    expect(row()?.textContent).toContain("Free on orders of $50 or more from this seller.");
  });

  it("free delivery within 1 mile", async () => {
    h.terms = { rate_cents: 0, radius_miles: 1, free_over_cents: null };
    draw();
    await waitFor(() => expect(row()?.textContent).toContain("Seller delivers: free within 1 mile"));
  });

  it("no terms to show keeps the plain row; a listing without seller delivery never asks", async () => {
    h.terms = null;
    draw();
    await waitFor(() => expect(row()).not.toBeNull());
    expect(row()?.querySelector("p")?.textContent).toBe("Seller delivers");
    cleanup();
    h.termsCalls = 0;
    h.ways = ["porch"];
    draw();
    await waitFor(() => expect(document.querySelector('[data-pickup-way="porch"]')).not.toBeNull());
    expect(h.termsCalls).toBe(0);
  });
});

describe("DEC-311: a guest who opens a shared moving sale sees it", () => {
  const sale = (n: number) => ({
    move_out_on: "2099-01-10", sale_name: "Eli moves out", sale_starts_on: null,
    items: Array.from({ length: n }, (_, i) => ({ id: `it${i}`, title: `Thing ${i}`, current_price_cents: 1000, status: "live", photo_path: null })),
  });
  const draw = (node: JSX.Element) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/u/eli-b?from=declutter"]}>{node}</MemoryRouter></QueryClientProvider>);
  };

  it("the guest's /u page reads the sale by the handle and draws its name, items and Follow sale -> sign-up and back", async () => {
    h.rpc = [];
    h.rpcData = sale(8);
    draw(<PublicProfileMovingSale handle="eli-b" currentUserId={null} isMe={false} />);
    expect(await screen.findByRole("heading", { name: "Eli moves out" })).toBeTruthy();
    expect(h.rpc).toEqual([{ fn: "declutter_public_moving_sale", args: { p_handle: "eli-b" } }]);
    expect(document.querySelectorAll("[data-guest-sale-item]").length).toBe(6);
    expect(screen.getByRole("link", { name: /Thing 0/ }).getAttribute("href")).toBe("/declutter/item/it0");
    expect(screen.getByRole("link", { name: "Follow sale" }).getAttribute("href")).toBe(`/signup?redirect=${encodeURIComponent("/u/eli-b?from=declutter")}`);
    fireEvent.click(screen.getByRole("button", { name: "Show all 8" }));
    expect(document.querySelectorAll("[data-guest-sale-item]").length).toBe(8);
  });

  it("no sale (or none left) draws nothing", async () => {
    h.rpc = [];
    h.rpcData = null;
    const r = draw(<GuestMovingSale handle="eli-b" />);
    await waitFor(() => expect(h.rpc.length).toBe(1));
    expect(r.container.querySelector("[data-testid='guest-moving-sale']")).toBeNull();
    cleanup();
    h.rpcData = sale(0);
    const r2 = draw(<GuestMovingSale handle="eli-b" />);
    await waitFor(() => expect(h.rpc.length).toBe(2));
    expect(r2.container.querySelector("[data-testid='guest-moving-sale']")).toBeNull();
  });

  it("the newest declutter_public_moving_sale is for guests only, never an address, test items left out", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
    const body = blankSqlComments(defs.get("declutter_public_moving_sale")?.stmt ?? "").replace(/\s+/g, " ");
    expect(body.length).toBeGreaterThan(1000);
    expect(body).toContain("IF (SELECT auth.uid()) IS NOT NULL OR p_handle IS NULL");
    expect(body).toContain("AND NOT i.seller_hidden AND NOT i.is_seed;");
    expect(body).not.toMatch(/address/i);
    const mig = blankSqlComments(readFileSync(resolve(__dirname, "../../supabase/migrations/20261213071636_declutter_public_moving_sale.sql"), "utf8")).replace(/\s+/g, " ");
    expect(mig).toContain("GRANT EXECUTE ON FUNCTION public.declutter_public_moving_sale(text) TO anon, service_role;");
  });

  it("a guest is never told the move-out date: not in the RPC's answer, not in the read, not on the screen", async () => {
    // RPC: the newest definition's answer object has no move_out_on key (it still ends the sale on that date).
    const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
    const body = blankSqlComments(defs.get("declutter_public_moving_sale")?.stmt ?? "").replace(/\s+/g, " ");
    expect(body.length).toBeGreaterThan(1000);
    const answer = body.slice(body.lastIndexOf("RETURN jsonb_build_object("));
    expect(answer).toContain("'sale_name', v_name");
    expect(answer).toContain("'sale_starts_on'");
    expect(answer).not.toMatch(/move_out|v_date\s*,|'moves?_?out/i);
    expect(body).toContain("IF v_date IS NULL OR v_date < v_today THEN RETURN NULL;");
    // Read: even an older deployment that still sends move_out_on never reaches the screen through the read.
    h.rpc = [];
    h.rpcData = { ...sale(2), sale_starts_on: "2099-01-03" };
    const got = await fetchPublicMovingSale("eli-b");
    expect(got?.startsOn).toBe("2099-01-03");
    expect(got?.items.length).toBe(2);
    expect(JSON.stringify(got)).not.toContain("2099-01-10");
    expect(Object.keys(got ?? {})).not.toContain("moveOutOn");
    // Screen: no move-out day, no "Moving out", no "through"; the start and the count stay.
    for (const startsOn of [null, "2099-01-03"]) {
      cleanup();
      h.rpcData = { ...sale(3), sale_starts_on: startsOn };
      const r = draw(<GuestMovingSale handle="eli-b" />);
      await screen.findByRole("heading", { name: "Eli moves out" });
      const text = r.container.textContent ?? "";
      expect(text).toContain("3 items for sale");
      expect(text).not.toMatch(/Jan 10|January 10|2099-01-10|moving out|move-out|through/i);
      if (startsOn) expect(text).toContain("Jan 3");
    }
  });
});

describe("DEC-031: a saved search's filters change in place", () => {
  const row = (over: Partial<SavedSearch> = {}): SavedSearch => ({
    id: "s1", name: "“crib” in Declutter", section: "declutter", query: "crib", category: null, min_budget: null, max_budget: 50,
    radius_miles: 25, parish: null, location_keyword: null, notify_enabled: true, notify_email: false, last_seen_at: "2026-12-01T00:00:00Z",
    created_at: "2026-11-01T00:00:00Z", free_only: false, porch_only: false, drops_only: false, conditions: [], trades_only: false, ways: [],
    origin_lat: 30.22, origin_lng: -92.02, ...over,
  });
  const draft = { section: "declutter" as const, query: "baby crib", category: null, minDollars: null, maxDollars: 80, radiusMiles: 10,
    origin: { lat: 30.2241, lng: -92.0198 }, extras: { freeOnly: false, porchOnly: true, dropsOnly: false, conditions: [] } };
  const draw = (at: string, d = draft) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const editId = new URLSearchParams(at.split("?")[1] ?? "").get("edit");
    return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[at]}><SaveSearchButton userId="u1" draft={d} editId={editId} /></MemoryRouter></QueryClientProvider>);
  };

  it("Edit filters opens Declutter Browse with the search's filters and ?edit=<id>", () => {
    const to = editFiltersPath(row());
    expect(to.startsWith("/declutter?")).toBe(true);
    const p = new URLSearchParams(to.split("?")[1]);
    expect([p.get("q"), p.get("max"), p.get("mi"), p.get("edit")]).toEqual(["crib", "50", "25", "s1"]);
    const sheet = read("src/pages/profile/SavedSearchesTab.tsx");
    expect(sheet).toContain('{search.section === "declutter" && (');
    expect(sheet).toContain("onClick={() => { const to = editFiltersPath(search); close(); navigate(to); }}");
    // Browse hands its ?edit= to the pill.
    expect(read("src/components/declutter/DeclutterBrowseView.tsx")).toContain('<SaveSearchButton compact={compact} userId={userId} editId={params.get("edit")}');
  });

  it("Browse from Edit filters with new filters says Update saved search, and it updates that row in place", async () => {
    h.rows = [row()];
    h.updates = [];
    draw("/declutter?q=baby+crib&max=80&mi=10&edit=s1");
    fireEvent.click(await screen.findByRole("button", { name: "Update saved search" }));
    await waitFor(() => expect(h.updates.length).toBe(1));
    const u = h.updates[0];
    expect(u.table).toBe("saved_searches");
    expect(u.eq).toEqual([["id", "s1"], ["user_id", "u1"]]);
    expect(u.patch).toMatchObject({ query: "baby crib", max_budget: 80, min_budget: null, radius_miles: 10, name: "“baby crib” in Declutter",
      porch_only: true, free_only: false, origin_lat: 30.22, origin_lng: -92.02 });
    expect(u.patch).not.toHaveProperty("notify_enabled");
    expect(u.patch).not.toHaveProperty("last_seen_at");
  });

  it("a name the member typed is kept; without ?edit the pill is the usual one", async () => {
    h.rows = [row({ name: "Nursery" })];
    h.updates = [];
    draw("/declutter?q=baby+crib&edit=s1");
    fireEvent.click(await screen.findByRole("button", { name: "Update saved search" }));
    await waitFor(() => expect(h.updates.length).toBe(1));
    expect(h.updates[0].patch).not.toHaveProperty("name");
    cleanup();
    draw("/declutter?q=baby+crib");
    expect(await screen.findByRole("button", { name: "Save this search" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Update saved search" })).toBeNull();
  });
});
