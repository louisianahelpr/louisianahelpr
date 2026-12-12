/**
 * VD-3 (owner 12-11, Vinted vs Declutter item 3): under the sell form's price, up to 3 recent Declutter sales of the
 * same category and condition, each with its sold price, beside the fair-price range (kept). Public sold data only:
 * the RPC answers a title and a price, never a buyer or seller. Nothing shows when there are none.
 *
 * @mutate src/components/declutter/DeclutterRecentSold.tsx | if (!on \|\| sold.isError \|\| !sold.data?.length) return null; | if (!on) return null;
 * @mutate src/lib/declutter/recentSold.ts |     .slice(0, 3) |     .slice(0, 9)
 * @mutate src/components/declutter/SellSummaryCard.tsx | {!form.free && <RecentSold category={form.category} conditionStars={form.conditionStars} at={hintAt} />} | {null}
 * @mutate src/components/declutter/DeclutterSellView.tsx | {!form.free && <RecentSold category={form.category} conditionStars={form.conditionStars} at={hintAt} />} | {null}
 * @mutate supabase/migrations/20261212044559_declutter_recent_sold.sql | RETURNS TABLE(title text, price_cents integer) | RETURNS TABLE(title text, price_cents integer, seller_id uuid)
 * @mutate supabase/migrations/20261212044559_declutter_recent_sold.sql | WHERE (SELECT count(DISTINCT y.seller_id) FROM one_per_pair y) >= 3 | WHERE (SELECT count(DISTINCT y.seller_id) FROM one_per_pair y) >= 1
 */
import { readFileSync } from "node:fs";
import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { cleanRecentSold } from "@/lib/declutter/recentSold";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));

import RecentSold from "@/components/declutter/DeclutterRecentSold";

const mount = (at: { lat: number; lng: number } | null = { lat: 30.45, lng: -91.15 }) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RecentSold category="kitchen" conditionStars={4} at={at} />
    </QueryClientProvider>,
  );

const rows = [
  { title: "Cast iron pot", price_cents: 2500 },
  { title: "Mixer", price_cents: 3000 },
  { title: "Toaster", price_cents: 800 },
  { title: "Fourth", price_cents: 900 },
];

describe("VD-3: recent sold items under the price", () => {
  beforeEach(() => { rpc.mockReset(); setLang("en"); });

  it("shows up to 3 sales with their sold prices, from the same category and condition", async () => {
    rpc.mockResolvedValue({ data: rows, error: null });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector("[data-recent-sold]")).not.toBeNull());
    expect(rpc).toHaveBeenCalledWith("declutter_recent_sold", expect.objectContaining({ p_category: "kitchen", p_condition_stars: 4 }));
    const items = [...container.querySelectorAll("[data-recent-sold] li")].map((li) => li.textContent);
    expect(items).toEqual(["Cast iron pot$25", "Mixer$30", "Toaster$8"]);
    expect(container.textContent).toContain("Recently sold near you");
  });

  it("no sales, an error, or no place: nothing at all", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const a = mount();
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(a.container.innerHTML).toBe("");
    a.unmount();
    rpc.mockResolvedValue({ data: null, error: { message: "Could not find the function", code: "PGRST202" } });
    const b = mount();
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(b.container.innerHTML).toBe("");
    b.unmount();
    const c = mount(null);
    expect(c.container.innerHTML).toBe("");
  });

  it("a bad row is dropped, never shown", () => {
    expect(cleanRecentSold([{ title: "", price_cents: 100 }, { title: "Free pan", price_cents: 0 }, { title: "Ok", price_cents: 150 }, null])).toEqual([{ title: "Ok", price_cents: 150 }]);
    expect(cleanRecentSold(rows)).toHaveLength(3);
  });

  it("in Spanish too", async () => {
    setLang("es");
    await ensureLangLoaded();
    rpc.mockResolvedValue({ data: rows, error: null });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector("[data-recent-sold]")).not.toBeNull());
    expect(container.textContent).toContain("Vendidos hace poco cerca de usted");
    setLang("en");
  });

  it("the RPC answers only a title and a price, signed in only, never anon", () => {
    const sql = blankSqlComments(readFileSync("supabase/migrations/20261212044559_declutter_recent_sold.sql", "utf8"));
    expect(sql).toContain("RETURNS TABLE(title text, price_cents integer)");
    // What leaves the function: the title and the price, nothing else (behaviour proven in ~/.lh-pglite/vd3-recent-sold.mjs).
    const flat = sql.replace(/\s+/g, " ");
    expect(flat).toContain("SELECT left(x.title, 80)::text, x.price_cents::integer FROM one_per_pair x");
    // lh-authz-rls review: a privacy floor, and never a removed or hidden listing or a blocked member.
    expect(flat).toContain("(SELECT count(DISTINCT y.seller_id) FROM one_per_pair y) >= 3");
    expect(flat).toContain("(SELECT count(DISTINCT y.buyer_id) FROM one_per_pair y) >= 3");
    expect(flat).toContain("AND NOT (c.seller_id = ANY (v_blocked)) AND NOT (c.buyer_id = ANY (v_blocked))");
    expect(flat).toContain("AND i.status NOT IN ('removed', 'rejected') AND NOT COALESCE(i.seller_hidden, false)");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.declutter_recent_sold\(text, integer, numeric, numeric\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/RAISE EXCEPTION 'not_authenticated'/);
    expect(sql).toMatch(/LIMIT 3;/);
    // Sell forms only: the item page never loads it (bundle budget).
    const itemView = blankComments(readFileSync("src/components/declutter/DeclutterItemView.tsx", "utf8"));
    expect(itemView).not.toContain("DeclutterRecentSold");
    for (const f of ["src/components/declutter/SellSummaryCard.tsx", "src/components/declutter/DeclutterSellView.tsx"]) {
      expect(blankComments(readFileSync(f, "utf8")), f).toMatch(/<RecentSold category=\{form\.category\} conditionStars=\{form\.conditionStars\} at=\{hintAt\} \/>/);
    }
  });
});
