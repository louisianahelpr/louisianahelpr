/**
 * Fix queue 12-3, packet Q5-03 (Declutter: Browse, search, filters, map and saved searches). One test per finding,
 * each named with its id.
 *
 * @mutate src/lib/savedSearches.ts |   const words = [...c].sort((a, b) => b - a).map( |   const words = [...c].map(
 * @mutate src/pages/search/SearchPage.tsx |         if (userId) query = query.neq("seller_id", userId); |
 * @mutate src/pages/search/SearchPage.tsx | if (q && (e.target as HTMLElement).closest?.("a")) pushRecentSearch(q); | if (false) pushRecentSearch(q);
 * @mutate src/pages/search/SearchStart.tsx | clearRecentSearches(); setRecent([]); | setRecent([]);
 * @mutate src/pages/search/SearchPage.tsx | max-w-3xl mx-auto" data-testid="search-page" | max-w-3xl" data-testid="search-page"
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rowSummary, filterWords, type SavedSearch } from "@/lib/savedSearches";
import { SEARCH_HISTORY_KEY } from "@/lib/searchHistory";

const calls = vi.hoisted(() => ({ neq: [] as unknown[][] }));
vi.mock("@/hooks/useFeature", () => ({ useFeatureStatus: (key: string) => ({ on: key === "declutter", settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
vi.mock("@/hooks/usePageTitle", () => ({ usePageTitle: () => undefined }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => new Set<string>() }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({ SaveSearchButton: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "ilike", "not", "in", "or", "order", "limit", "eq"]) b[m] = () => b;
    b.neq = (...a: unknown[]) => { calls.neq.push([table, ...a]); return b; };
    const data = table === "declutter_items" ? [{ id: "i1", title: "Lamp", description: "", category: "home_decor", current_price_cents: 500, price_cents: 500, area_label: "Lafayette", status: "live" }] : [];
    b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data, error: null, count: data.length }).then(res);
    return b;
  };
  return { supabase: { from: (t: string) => builder(t), rpc: async () => ({ data: [], error: null }) } };
});

import SearchPage from "@/pages/search/SearchPage";

function mount(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><SearchPage /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => { calls.neq = []; localStorage.clear(); });
afterEach(cleanup);

const base = { id: "s1", user_id: "u1", section: "declutter", name: "Lamps in Declutter", query: "lamp", category: null, min_budget: null, max_budget: null, radius_miles: null, notify_enabled: true, notify_email: true } as unknown as SavedSearch;

describe("Q5-03", () => {
  it("DEC-036: a saved search's condition reads in the Filters words, best first", () => {
    expect(filterWords({ ...base, conditions: [4, 5] }).join("|")).toBe("Like new or Lightly used");
    expect(filterWords({ ...base, conditions: [5] }).join("|")).toBe("Like new");
    expect(filterWords({ ...base, conditions: [3, 4, 5] }).join("|")).toBe("Like new, Lightly used or Used, some wear");
    expect(rowSummary({ ...base, conditions: [4, 5] })).not.toMatch(/star/i);
  });

  it("FTU-0234: a row says its section unless the name already does", () => {
    expect(rowSummary({ ...base, name: "Lawn care under $200", section: "jobs", max_budget: 200 } as SavedSearch)).toBe("Jobs · Email · under $200");
    expect(rowSummary(base)).toBe("Email");
    expect(rowSummary({ ...base, name: "Lawn in Jobs", section: "jobs" } as SavedSearch)).toBe("Email");
  });

  it("DEC-028: a signed-in search leaves the viewer's own listings out", async () => {
    mount("/search?q=lamp");
    await screen.findByText("Lamp");
    expect(calls.neq.filter((c) => c[0] === "declutter_items" && c[1] === "seller_id" && c[2] === "me").length).toBeGreaterThanOrEqual(2);
  });

  it("FTU-0215: tapping a result remembers the search, and Recent searches can be cleared", async () => {
    mount("/search?q=lamp");
    fireEvent.click(await screen.findByText("Lamp"));
    expect(JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) ?? "[]")).toEqual(["lamp"]);
    cleanup();
    mount("/search");
    const recent = await screen.findByRole("region", { name: "Recent searches" });
    fireEvent.click(within(recent).getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Recent searches" })).toBeNull());
    expect(localStorage.getItem(SEARCH_HISTORY_KEY)).toBeNull();
  });

  it("V-091 / DEC-041: the search column is centred, and the guest Sell link uses the member's words", () => {
    mount("/search");
    expect(screen.getByTestId("search-page").className).toContain("mx-auto");
    const guest = readFileSync(resolve(__dirname, "../../components/declutter/DeclutterGuestHome.tsx"), "utf8");
    expect(guest).toContain('"decl.sellSomething"');
    const en = readFileSync(resolve(__dirname, "../../lib/i18n/enDeclutter.ts"), "utf8") + readFileSync(resolve(__dirname, "../../lib/i18n/enDeclBrowse.ts"), "utf8");
    expect(en).toMatch(/"decl.sellSomething": "Sell an item"/);
  });
});
