/**
 * Q2725 (Shops opens to everyone, 11-12): with the shops switch on, /search lists matching shops with their count
 * beside Jobs and Declutter; a guest is never searched there (anon is refused, so the read would fail and blank the
 * whole page); with the switch off, nothing is read and the line says Shops is coming soon.
 * SHO-015 (fix queue 12-03): the shops come from shops_browse, Shops Browse's own search, nearest first.
 *
 * @mutate src/pages/search/SearchPage.tsx |  const shopsOn = shops.on && !!user; |  const shopsOn = shops.on;
 * @mutate src/pages/search/useShopHits.ts |    enabled: on && q.length > 0 && origin.status !== "pending", |    enabled: false,
 * @mutate src/pages/search/useShopHits.ts | m.browseShops({ lat, lng, query: q }) | m.browseShops({ lat, lng })
 * @mutate src/pages/search/useShopHits.ts | m.browseShops({ lat, lng, query: q }) | m.browseShops({ lat: null, lng: null, query: q })
 * @mutate src/pages/search/SearchPage.tsx |              <Row key={s.id} to={`/shops/${s.id}`} |              <Row key={s.id} to={`/shop/${s.id}`}
 * @mutate src/lib/declutter/searchMatch.ts |    return `or(${t}.ilike.*${loose}*,${d}.ilike.*${loose}*,${c}.ilike.*${loose}*)`; |    return `or(title.ilike.*${loose}*,description.ilike.*${loose}*,category.ilike.*${loose}*)`;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  shopsOn: true,
  user: { id: "u1" } as { id: string } | null,
  shops: [] as Record<string, unknown>[],
  reads: [] as { table: string }[],
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/hooks/useFeature", () => ({ useFeatureStatus: (key: string) => ({ on: key === "shops" ? state.shopsOn : false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: state.user, profile: { latitude: "30.2", longitude: "-92.0", zip_code: null, parish: null } }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(state.shopsOn ? ["shops"] : []), settled: true }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/usePageTitle", () => ({ usePageTitle: () => undefined }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => new Set<string>() }));
vi.mock("@/lib/hideUnopenedInApp", () => ({ hideUnopenedInApp: () => false }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({ SaveSearchButton: () => null }));
vi.mock("@/lib/declutter/api", () => ({ fetchPhotos: async () => [], photoPublicUrl: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = (table: string) => {
    state.reads.push({ table });
    const b: Record<string, unknown> = {};
    for (const m of ["select", "ilike", "not", "neq", "in", "order", "limit", "eq", "is"]) b[m] = () => b;
    b.or = () => b;
    const out = { data: [], error: null, count: 0 };
    b.then = (res: (v: unknown) => unknown) => Promise.resolve(out).then(res);
    return b;
  };
  return { supabase: { from: (t: string) => rows(t), rpc: async (name: string, args: Record<string, unknown>) => {
    state.calls.push({ name, args });
    return { data: name === "shops_browse" ? state.shops : [], error: null };
  } } };
});

import SearchPage from "./SearchPage";
import { SHOP_HITS_MAX } from "./useShopHits";
import { searchOrFilter } from "@/lib/declutter/searchMatch";

const shop = (i: number, name: string) => ({ id: `s${i}`, name, category: "bakery", category_label: "Bakery and cakes", group_slug: "food_to_order", area_label: "Lafayette", logo_ref: null, cover_ref: null });

function mount(q = "cake") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/search?q=${q}`]}>
        <SearchPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.shopsOn = true;
  state.user = { id: "u1" };
  state.shops = [shop(1, "Mimi's Kitchen"), shop(2, "Cake Lady")];
  state.reads = [];
  state.calls = [];
});

describe("Q2725: /search finds Shops once the switch is on", () => {
  it("SHO-015: a member sees what Shops Browse finds for the words, in its order (nearest first), with the count and each shop's category and area", async () => {
    mount();
    expect(await screen.findByRole("heading", { name: /Shops/ })).toBeInTheDocument();
    const links = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/shops/"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/shops/s1", "/shops/s2"]);
    expect(links[0].textContent).toContain("Bakery and cakes · Lafayette");
    expect(screen.getByRole("button", { name: "Shops · 2" })).toBeInTheDocument();
    expect(state.calls.filter((c) => c.name === "shops_browse").map((c) => c.args)).toEqual([{ p_lat: 30.2, p_lng: -92, p_limit: 60, p_query: "cake" }]);
    expect(state.reads.some((r) => r.table === "shops")).toBe(false);
    expect(screen.queryByText(/Shops is coming soon/)).toBeNull();
  });

  it("SHO-015: past 20 shops the way on is Shops Browse with the same words, and a full page reads 60+", async () => {
    expect(SHOP_HITS_MAX).toBe((await import("@/lib/shops/api")).SHOPS_BROWSE_PAGE);
    state.shops = Array.from({ length: 60 }, (_, i) => shop(i, `Shop ${i}`));
    mount("king%20cake");
    fireEvent.click(await screen.findByRole("button", { name: "Shops · 60+" }));
    const links = screen.getAllByRole("link").filter((a) => /^\/shops\/s/.test(a.getAttribute("href") ?? ""));
    expect(links).toHaveLength(20);
    expect(screen.getByRole("link", { name: "See all 60+ in Shops" }).getAttribute("href")).toBe("/shops?q=king%20cake");
  });

  it("searchOrFilter asks the columns it is given", () => {
    const f = searchOrFilter("cake", ["name", "about", "category"]);
    expect(f).toContain("name.imatch.[cç][aàáâãä]k[eèéêë]");
    expect(f).toContain("about.imatch.[cç][aàáâãä]k[eèéêë]");
    expect(f).not.toContain("title.ilike");
  });

  it("a guest is not searched in Shops (anon is refused)", async () => {
    state.user = null;
    mount();
    await screen.findByText(/Nothing matches/);
    expect(state.reads.some((r) => r.table === "shops")).toBe(false);
    expect(state.calls.some((c) => c.name === "shops_browse")).toBe(false);
  });

  it("switch off: shops are never read and nothing names Shops (M8, owner 11-16: hidden until it launches)", async () => {
    state.shopsOn = false;
    mount();
    await screen.findByText(/Nothing matches/);
    expect(screen.queryByText(/Shops (and Homes )?(is|are) coming soon/)).toBeNull();
    expect(state.reads.some((r) => r.table === "shops")).toBe(false);
    expect(state.calls.some((c) => c.name === "shops_browse")).toBe(false);
  });
});
