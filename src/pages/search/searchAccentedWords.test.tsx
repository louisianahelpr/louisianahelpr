/**
 * DEC-022 (Q5-01 review): /search asks the database with an filter, and the database does not ignore accents. The
 * filter must still reach "Cuna de niño" for "nino" or "niño", and "Café table" for "cafe", WITHOUT matching everything:
 * the page reads only the newest 20 rows (2026-12-11), so 25 newer listings that do not match sit ahead of the real ones.
 * The mock database applies the imatch regexes (case-insensitive, accents differ), newest first, 20 rows (2026-12-11).
 *
 * @mutate src/lib/declutter/searchMatch.ts |     const loose = trimmed.replace(/[aeioucny]/g, (ch) => `[${ch}${ACCENTED[ch]}]`); |     const loose = trimmed.replace(/[aeioucny]/g, "_");
 */
import { describe, it, expect } from "vitest";
import { vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { searchOrFilter } from "@/lib/declutter/searchMatch";

const db = vi.hoisted(() => ({
  all: [
    ...Array.from({ length: 25 }, (_, n) => ({ id: `junk${n}`, title: `Oak desk ${n}`, description: null, category: "home", current_price_cents: null, price_cents: 1000, area_label: null })),
    { id: "i1", title: "Cuna de niño", description: null, category: "baby", current_price_cents: null, price_cents: 4000, area_label: null },
    { id: "i2", title: "Café table", description: null, category: "home", current_price_cents: null, price_cents: 3000, area_label: null },
    { id: "i3", title: "Brass lamp", description: null, category: "home", current_price_cents: null, price_cents: 2000, area_label: null },
  ],
}));

/** One `or(title.imatch.P,description.imatch.P,category.imatch.P)` group per word, all required. */
function ilikeRows(filter: string) {
  const pats = [...filter.matchAll(/or\(title\.imatch\.([^,]*),/g)].map((m) => new RegExp(m[1], "i"));
  return db.all.filter((r) => pats.every((p) => p.test(r.title)));
}

vi.mock("@/hooks/useFeature", () => ({ useFeatureStatus: (key: string) => ({ on: key === "declutter", settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/usePageTitle", () => ({ usePageTitle: () => undefined }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => new Set<string>() }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({ SaveSearchButton: () => null }));
vi.mock("@/lib/declutter/api", () => ({ fetchPhotos: async () => [], photoPublicUrl: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = (table: string) => {
    let filter = "";
    const b: Record<string, unknown> = {};
    let max = 1000;
    for (const m of ["select", "ilike", "not", "neq", "in", "order", "eq"]) b[m] = () => b;
    b.limit = (n: number) => { max = n; return b; };
    b.or = (f: string) => { filter = f; return b; };
    b.then = (res: (v: unknown) => unknown) => {
      const all = table === "declutter_items" ? ilikeRows(filter) : [];
      const data = all.slice(0, max);
      return Promise.resolve({ data, error: null, count: all.length }).then(res);
    };
    return b;
  };
  return { supabase: { from: (t: string) => rows(t), rpc: async () => ({ data: [], error: null }) } };
});

import SearchPage from "./SearchPage";

function open(q: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/search?q=${encodeURIComponent(q)}`]}><SearchPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DEC-022: /search finds accented listings", () => {
  it("the filter for 'cafe' matches the raw title 'Café table' the way ilike would", () => {
    expect(ilikeRows(searchOrFilter("cafe")!).map((r) => r.id)).toEqual(["i2"]);
    expect(ilikeRows(searchOrFilter("café")!).map((r) => r.id)).toEqual(["i2"]);
    expect(ilikeRows(searchOrFilter("lamp")!).map((r) => r.id)).toEqual(["i3"]);
  });
  for (const q of ["nino", "niño"]) {
    it(`the page lists 'Cuna de niño' for "${q}"`, async () => {
      open(q);
      expect(await screen.findByText("Cuna de niño")).toBeTruthy();
      expect(screen.queryByText("Café table")).toBeNull();
    });
  }
});
