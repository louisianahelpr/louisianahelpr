/**
 * F070 (owner UI audit 11-09; lead decision 11-09, "the audit wins", superseding the owner's 09-11 removal for this
 * case): a guest who arrives on /browse WITH a search (/browse?q=yard, from the landing page's search) gets a search
 * field holding that word above the list, so a search with no results can try another word instead of only
 * "Clear search". Plain /browse opens with no field; G1 (audit 1123) gives it the search icon that opens one (guestBrowseWebHeaderRow.test.tsx). The field does not take focus on arrival.
 *
 * @mutate src/pages/home/DashboardGuest.tsx |   const [arrivedWithSearch, setArrivedWithSearch] = useState(() => !!filters.searchQuery); |   const [arrivedWithSearch, setArrivedWithSearch] = useState(() => false);
 * @mutate src/pages/home/GuestBrowseHeaderRow.tsx |       {filters.searchOpen ? ( |       {false ? (
 * @mutate src/components/dashboard/browseTasksToolbar/BrowseSearchBar.tsx |     if (!el \|\| !autoFocus) return; |     if (!el) return;
 *
 * Walk 12-1 (FINDINGS.md:228): a guest who taps a /search category chip lands on /browse?cat=moving; on the phone the
 * only sign was a "1" on the Filters icon, with no one-tap way off. The phone now shows "Moving ×" (JobActiveFilters,
 * as member phone Browse); tapping × clears it and the ?cat= with it.
 * @mutate src/pages/home/DashboardGuest.tsx |     {appLook && filters.selectedCategory && <div className="pt-2"><JobActiveFilters | {false && <div className="pt-2"><JobActiveFilters
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// Every read on the page answers empty, never prod (the same stubs as DashboardGuest.mounts.test.tsx).
vi.mock("@/integrations/supabase/client", () => {
  const done = { data: [], count: 0, error: null };
  const chain: Record<string, unknown> = new Proxy({}, {
    get: (_t, k) => (k === "then" ? (r: (v: typeof done) => unknown) => Promise.resolve(done).then(r) : () => chain),
  });
  return { supabase: { from: () => chain, rpc: () => chain, auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => chain, removeChannel: () => {} } };
});
vi.mock("./fetchGuestJobs", () => ({ fetchGuestJobs: async () => ({ jobs: [], rowsRead: 0 }), useBrowseShellHandoff: () => {} }));
vi.mock("./useGuestSessionCheck", () => ({ useGuestSessionCheck: () => true }));
vi.mock("./useGuestPosterEnrichment", () => ({ useGuestPosterEnrichment: (jobs: unknown[]) => ({ jobs, enrichmentSettled: true }) }));
vi.mock("@/components/BrowseMap", () => ({ BrowseMap: () => null }));
// Q2836 (owner 11-29, "One look for both"): the PublicHeaderPage branch tested here is the wide desktop browser's;
// phone web wears the app's guest screen (src/test/oneLookPhoneAndApp1129.test.tsx).
// The phone case below flips it to the app look.
const look = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => look.desktop }));

import DashboardGuest from "./DashboardGuest";

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

function mount(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <DashboardGuest />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const field = () => screen.queryByRole("combobox", { name: "Search jobs" }) as HTMLInputElement | null;

describe("guest /browse keeps a search field for a visit that came with a search (F070)", () => {
  it("/browse?q=yard shows the field with the word in it, unfocused, and it takes another word", async () => {
    mount("/browse?q=yard");
    await new Promise((r) => setTimeout(r, 50));
    const input = field();
    expect(input, "no search field on /browse?q=yard").not.toBeNull();
    expect(input!.value).toBe("yard");
    expect(document.activeElement).not.toBe(input);
    fireEvent.change(input!, { target: { value: "" } });
    // Emptied, it stays: the point is trying another word.
    expect(field()).not.toBeNull();
    fireEvent.change(field()!, { target: { value: "fence" } });
    expect(field()!.value).toBe("fence");
  });

  it("plain /browse still has no search field (owner 09-11)", async () => {
    mount("/browse");
    await new Promise((r) => setTimeout(r, 50));
    expect(field()).toBeNull();
    expect(screen.queryAllByRole("searchbox").length + screen.queryAllByRole("combobox").length).toBe(0);
  });
});

describe("guest phone /browse names the category that is on (FINDINGS.md:228)", () => {
  it("/browse?cat=moving shows a removable 'Moving' chip; × clears it and the ?cat=", async () => {
    look.desktop = false;
    try {
      const { container } = mount("/browse?cat=moving");
      await new Promise((r) => setTimeout(r, 50));
      const row = container.querySelector('[data-active-filters="jobs"]') as HTMLElement | null;
      expect(row, "no active-filter row on /browse?cat=moving").not.toBeNull();
      expect(row!.textContent).toContain("Moving");
      fireEvent.click(screen.getByRole("button", { name: "Remove filter: Moving" }));
      expect(container.querySelector('[data-active-filters="jobs"]')).toBeNull();
      await vi.waitFor(() => expect(screen.getByTestId("where").textContent).not.toMatch(/cat=/));
    } finally {
      look.desktop = true;
    }
  });

  it("nothing on: no chip row at all (no layout shift)", async () => {
    look.desktop = false;
    try {
      const { container } = mount("/browse");
      await new Promise((r) => setTimeout(r, 50));
      expect(container.querySelector('[data-active-filters="jobs"]')).toBeNull();
    } finally {
      look.desktop = true;
    }
  });
});
