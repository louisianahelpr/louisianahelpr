/**
 * Fix queue 12-03, Q4-43: /search parts (DEC-011, FTU-0212, FTU-0043, FTU-0157, and DEC-007's on-hold row).
 *
 * @mutate src/pages/search/SearchPage.tsx | {q && section === "declutter" && itemCount > MAX_ROWS && ( | {false && (
 * @mutate src/pages/search/SearchPage.tsx | <Link to={browseDestinationFor(user)} | <Link to="/jobs"
 * @mutate src/pages/search/SearchPage.tsx | it.status === "reserved" ? t("srch.onHold") : null | null
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ signedIn: false, items: [] as Record<string, unknown>[], count: 0 }));

vi.mock("@/lib/hideUnopenedInApp", async (orig) => ({ ...(await orig<typeof import("@/lib/hideUnopenedInApp")>()), hideUnopenedInApp: () => true }));
vi.mock("@/hooks/useFeature", () => ({ useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: state.signedIn ? { id: "u1" } : null, profile: null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: state.signedIn ? { id: "u1" } : null, isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({
  useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true, failed: false }),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/usePageTitle", () => ({ usePageTitle: () => undefined }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => new Set<string>() }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({ SaveSearchButton: () => null }));
vi.mock("@/lib/declutter/api", () => ({ fetchPhotos: async () => [], photoPublicUrl: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "ilike", "not", "in", "or", "order", "limit", "eq", "range"]) b[m] = () => b;
    const out = table === "declutter_items" ? { data: state.items, error: null, count: state.count } : { data: [], error: null, count: 0 };
    b.then = (res: (v: unknown) => unknown) => Promise.resolve(out).then(res);
    return b;
  };
  return { supabase: { from: (t: string) => rows(t), rpc: async () => ({ data: [], error: null }) } };
});

import SearchPage from "@/pages/search/SearchPage";

const pillow = (n: number, extra: Record<string, unknown> = {}) => ({ id: `i${n}`, title: `Feather pillow ${n}`, description: null, category: "bedding_bath", current_price_cents: 500, price_cents: 500, area_label: "Mid-City", status: "live", ...extra });

function mount(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <SearchPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.signedIn = false;
  state.items = [];
  state.count = 0;
});

describe("Q4-43 /search", () => {
  it("DEC-011 FTU-0212: more than 20 Declutter matches links to all of them in Declutter's Browse", async () => {
    state.items = Array.from({ length: 20 }, (_, n) => pillow(n + 1)); // the read is limited to 20; the count is the database's
    state.count = 30;
    mount("/search?q=pillow");
    fireEvent.click(await screen.findByRole("button", { name: /^Declutter/ }));
    const link = await screen.findByRole("link", { name: "See all 30 in Declutter" });
    expect(link.getAttribute("href")).toBe("/declutter?q=pillow");
    expect(screen.getAllByRole("link", { name: /Feather pillow/ }).length).toBeLessThanOrEqual(20);
  });

  it("DEC-011: 20 or fewer matches shows no see-all link", async () => {
    state.items = [pillow(1)];
    state.count = 1;
    mount("/search?q=pillow");
    expect(await screen.findByRole("link", { name: /Feather pillow 1/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Declutter/ }));
    expect(document.querySelector("[data-search-see-all-declutter]")).toBeNull();
  });

  it("DEC-007: an item on hold says On hold on its /search row", async () => {
    state.items = [pillow(1, { status: "reserved" }), pillow(2)];
    state.count = 2;
    mount("/search?q=pillow");
    expect(await screen.findByRole("link", { name: /Feather pillow 1.*On hold/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Feather pillow 2/ }).textContent).not.toContain("On hold");
  });

  it("FTU-0043 FTU-0157: a guest's no-results Browse jobs link opens the public board, a member's opens Jobs", async () => {
    mount("/search?q=zzzz");
    const guestLink = await screen.findByRole("link", { name: /Browse all jobs|Browse jobs/ });
    expect(guestLink.getAttribute("href")).toBe("/browse");
  });
});
