/**
 * SHO-432: the reviews list stopped at the newest 100 while the rating counted all of them. A full first page shows
 * "Show more reviews", which reads the next 100 after the last one held; a short page ends the list.
 *
 * @mutate src/components/shops/ShopReviews.tsx |   const canShowMore = !!d && !older.done && (older.rows.length > 0 \|\| d.reviews.length >= SHOP_REVIEWS_PAGE); |   const canShowMore = false;
 * @mutate supabase/migrations/20261217022503_shops_reviews_show_more.sql |                       OR r.created_at < p_before_at |                       OR r.created_at > p_before_at
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resolve } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const calls = vi.hoisted(() => ({ rpc: [] as [string, Record<string, unknown>][] }));
const rev = (i: number) => ({ id: `r${i}`, stars: 5, comment: `Review ${i}`, created_at: new Date(Date.UTC(2026, 10, 1) - i * 60_000).toISOString() });
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.rpc.push([name, args]);
      if (name !== "shops_shop_reviews") return { data: null, error: { message: `unexpected ${name}` } };
      const first = !args.p_before_id;
      const reviews = first ? Array.from({ length: 100 }, (_, i) => rev(i)) : [rev(100), rev(101)];
      return { data: { rating: 5, review_count: 102, reviews }, error: null };
    },
  },
}));
vi.mock("@/components/ReportDialog", () => ({ default: () => null }));

import { ShopReviewsCard } from "./ShopReviews";

beforeEach(() => { calls.rpc = []; });

describe("SHO-432: Show more reviews", () => {
  it("a full first page offers more; the next page is read after the last review and ends the list", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ShopReviewsCard shopId="s1" /></QueryClientProvider>);
    expect(await screen.findByText("Review 99")).toBeTruthy();
    expect(calls.rpc[0]).toEqual(["shops_shop_reviews", { p_shop_id: "s1" }]);
    fireEvent.click(screen.getByRole("button", { name: "Show more reviews" }));
    expect(await screen.findByText("Review 101")).toBeTruthy();
    expect(calls.rpc[1]).toEqual(["shops_shop_reviews", { p_shop_id: "s1", p_before_at: rev(99).created_at, p_before_id: "r99" }]);
    // The second page has landed (above), so the button's absence is the end of the list, not a first paint.
    expect(screen.queryByRole("button", { name: "Show more reviews" })).toBeNull();
  });

  it("the server reads the page after the cursor, newest first", () => {
    const defs = effectiveDefs(resolve(import.meta.dirname, "../../../supabase/migrations"));
    const b = blankSqlComments(defs.get("shops_shop_reviews")?.stmt ?? "").replace(/\s+/g, " ");
    expect(b).toContain("p_before_at timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL");
    expect(b).toContain("AND (p_before_at IS NULL OR r.created_at < p_before_at OR (r.created_at = p_before_at AND p_before_id IS NOT NULL AND r.id > p_before_id))");
    expect(b).toContain("ORDER BY r.created_at DESC, r.id LIMIT 100");
  });
});
