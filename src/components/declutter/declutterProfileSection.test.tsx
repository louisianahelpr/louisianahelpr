/**
 * Deep audit 2026-10-28 #61 / #28: a seller's profile showed no Declutter sales or reviews. DeclutterProfileSection
 * (mounted on /user/:userId under SellingNowRow) shows "N sold" (declutter_seller_sold_count, hidden at 0) and the
 * Declutter reviews others left them, split by side, with no reviewer names; nothing with neither, or for a viewer
 * without Declutter.
 * @mutate src/components/declutter/DeclutterProfileSection.tsx | mark="From buyers" reviews={all.filter((r) => r.reviewer_side === "buyer")} /> | mark="From buyers" reviews={all} />
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |   if (all.length === 0 && soldCount === 0) return null; |   if (false) return null;
 * @mutate src/components/declutter/DeclutterProfileSection.tsx | queryFn: () => fetchProfileReviews(userId), enabled: on }); | queryFn: () => fetchProfileReviews(userId), enabled: true });
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |           onRetry={() => { void reviews.refetch(); void sold.refetch(); }} |           onRetry={() => { void reviews.refetch(); }}
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |   const words = reviews.filter((r) => r.comment && r.comment.trim()).slice(0, 3); |   const words = reviews.filter((r) => r.comment && r.comment.trim());
 * @mutate src/lib/declutter/profile.ts |   return { avg: Math.round((sum / reviews.length) * 10) / 10, count: reviews.length }; |   return { avg: Math.round(sum / reviews.length), count: reviews.length };
 * "N sold" (lead 2026-10-28, builder 1's 20261028202132):
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |         {soldCount > 0 && all.length > 0 && <p | {soldCount >= 0 && all.length >= 0 && <p
 * Audit 11-21 (P21): with no reviews, "DECLUTTER · 6 sold" was a heading row with nothing under it.
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |       {all.length === 0 && (\n        <p className="rounded-2xl liquid-glass p-card | {false && (\n        <p className="rounded-2xl liquid-glass p-card
 * @mutate src/components/declutter/DeclutterProfileSection.tsx | queryFn: () => fetchSellerSoldCount(userId), enabled: on }); | queryFn: () => fetchSellerSoldCount(userId), enabled: true });
 * @mutate src/lib/declutter/profile.ts |   if (res.error && isMissingRpcNamed(res.error, "declutter_seller_sold_count")) return null; |   void isMissingRpcNamed;
 * @mutate src/lib/declutter/profile.ts |   const res = await supabase.rpc("declutter_seller_sold_count", { p_seller_id: sellerId }); |   const res = await supabase.rpc("declutter_seller_sold_count", { p_seller_id: "me" });
 * Owner 12-10 ("all my sold things should show on my profile"): a "Sold" grid of Declutter sales AND items marked
 * sold elsewhere (declutter_seller_sold_items, 20261210211744), photo + title + price + date only, twelve then See all.
 * Server side (both kinds, the count equals the list, no private column): src/test/pglite/declutterSoldItemsOnProfile.pglite.mjs
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |       {soldCount > 0 && <SoldItemsGrid userId={userId} count={soldCount} />} |       {soldCount < 0 && <SoldItemsGrid userId={userId} count={soldCount} />}
 * @mutate src/components/declutter/DeclutterProfileSection.tsx |         {count > SOLD_ITEMS_FIRST && ( |         {count > 99999 && (
 * @mutate src/components/declutter/DeclutterProfileSection.tsx | queryFn: () => fetchSellerSoldItems(userId, SOLD_ITEMS_ALL), enabled: all }); | queryFn: () => fetchSellerSoldItems(userId, SOLD_ITEMS_FIRST), enabled: all });
 * @mutate src/lib/declutter/profile.ts |   if (res.error && isMissingRpcNamed(res.error, "declutter_seller_sold_items")) return null; |   void isMissingRpcNamed;
 * @mutate src/lib/declutter/profile.ts | export const SOLD_ITEMS_FIRST = 12; | export const SOLD_ITEMS_FIRST = 200;
 * A3-75 (audit 11-01): each review shown has Report, which opens the shared ReportDialog for that review.
 * @mutate src/components/declutter/DeclutterProfileSection.tsx | onClick={() => setReporting(r.id)} data-report="declutter_review" | onClick={() => setReporting(null)} data-report="declutter_review"
 * @mutate src/components/declutter/DeclutterProfileSection.tsx | reportedType="declutter_review" reportedId={reporting} | reportedType="review" reportedId={reporting}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  on: true,
  reviews: [] as unknown[],
  sold: 0 as number | "missing",
  failReviews: 0,
  failSold: 0,
  soldItems: [] as unknown[] | "missing",
  calls: [] as unknown[],
}));

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => state.on }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `/storage/v1/object/public/declutter/${p}` } }) }) },
    rpc: async (name: string, args: unknown) => {
      state.calls.push([name, args]);
      if (name === "declutter_seller_sold_count") {
        if (state.sold === "missing") {
          return { data: null, error: { message: "Could not find the function public.declutter_seller_sold_count(p_seller_id) in the schema cache", code: "PGRST202" }, status: 404 };
        }
        if (state.failSold > 0) {
          state.failSold--;
          return { data: null, error: { message: "feature_disabled", code: "42501" } };
        }
        return { data: state.sold, error: null };
      }
      if (name === "declutter_seller_sold_items") {
        if (state.soldItems === "missing") {
          return { data: null, error: { message: "Could not find the function public.declutter_seller_sold_items(p_limit, p_seller_id) in the schema cache", code: "PGRST202" }, status: 404 };
        }
        const limit = (args as { p_limit: number }).p_limit;
        return { data: state.soldItems.slice(0, limit), error: null };
      }
      if (state.failReviews > 0) {
        state.failReviews--;
        return { data: null, error: { message: "boom", code: "XX000" } };
      }
      return { data: state.reviews, error: null };
    },
  },
}));

vi.mock("@/components/ReportDialog", () => ({
  default: ({ reportedType, reportedId }: { reportedType: string; reportedId: string }) => <div role="dialog" data-type={reportedType} data-id={reportedId} />,
}));

import { DeclutterProfileSection } from "./DeclutterProfileSection";
import { fetchSellerSoldItems } from "@/lib/declutter/profile";

const review = (id: string, side: "buyer" | "seller", stars: number, comment: string | null, tags: string[] = [], day = 21) => ({
  id, reviewer_side: side, stars, comment, created_at: `2026-10-${day}T15:00:00Z`, tags,
});

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterProfileSection userId="u1" /></QueryClientProvider>);
}

const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  state.on = true;
  state.reviews = [];
  state.sold = 0;
  state.failReviews = 0;
  state.failSold = 0;
  state.soldItems = [];
  state.calls = [];
});

describe("Declutter sales and reviews on a profile (#61)", () => {
  it("N sold beside the heading; reviews by side: average, count, top tags and the three newest words, never a name", async () => {
    state.sold = 12;
    state.reviews = [
      review("r1", "buyer", 5, "Easy pickup, exactly as shown.", ["easy_pickup", "as_described"], 25),
      review("r2", "buyer", 4, null, ["easy_pickup"], 24),
      review("r4", "buyer", 5, "Second.", [], 23),
      review("r5", "buyer", 5, "Third.", [], 22),
      review("r6", "buyer", 4, "Fourth, too old to show.", [], 20),
      review("r3", "seller", 3, "Came a bit late.", ["friendly"]),
    ];
    show();
    const section = await screen.findByRole("region", { name: /^Declutter reviews/ });
    expect(state.calls).toEqual(expect.arrayContaining([
      ["declutter_visible_reviews", { p_user_id: "u1" }],
      ["declutter_seller_sold_count", { p_seller_id: "u1" }],
    ]));
    expect(section.querySelector("[data-profile-sold]")).toHaveTextContent("12 sold");
    const buyers = section.querySelector('[data-profile-reviews="From buyers"]')!;
    expect(buyers).toHaveTextContent("4.6");
    expect(buyers).toHaveTextContent("5 reviews");
    expect(buyers).toHaveTextContent("Easy pickup (2) · As described (1)");
    expect(buyers).toHaveTextContent("Easy pickup, exactly as shown.");
    expect(buyers).toHaveTextContent("Third.");
    expect(buyers).not.toHaveTextContent("Fourth, too old to show.");
    expect(buyers).not.toHaveTextContent("Came a bit late.");
    const sellers = section.querySelector('[data-profile-reviews="From sellers"]')!;
    expect(sellers).toHaveTextContent("3.0");
    expect(sellers).toHaveTextContent("1 review");
    expect(sellers).toHaveTextContent("Came a bit late.");
  });

  it("sold but no reviews yet: the section says Declutter and N sold, with no reviews box", async () => {
    state.sold = 1;
    show();
    const section = await screen.findByRole("region", { name: "Declutter" });
    // Audit 11-21 (P21): the count is the section's content (a card under the heading), not a lone heading row.
    const sold = section.querySelectorAll("[data-profile-sold]");
    expect(sold).toHaveLength(1);
    expect(sold[0]).toHaveTextContent("1 sold · No Declutter reviews yet");
    expect(sold[0].className).toContain("liquid-glass");
    expect(section.querySelector("[data-profile-reviews]")).toBeNull();
  });

  it("0 sold, or the read not deployed yet: no sold line", async () => {
    state.reviews = [review("r1", "buyer", 5, "Great.")];
    const zero = show();
    await screen.findByRole("region", { name: /^Declutter reviews/ });
    expect(zero.container.querySelector("[data-profile-sold]")).toBeNull();
    zero.unmount();
    state.sold = "missing";
    const missing = show();
    await screen.findByRole("region", { name: /^Declutter reviews/ });
    expect(missing.container.querySelector("[data-profile-sold]")).toBeNull();
    expect(screen.queryByText(/couldn't load/)).toBeNull();
  });

  it("nothing to show, or no Declutter for this viewer: nothing at all", async () => {
    const empty = show();
    await waitFor(() => expect(state.calls.length).toBe(2));
    await settle();
    expect(empty.container.innerHTML).toBe("");
    empty.unmount();
    state.on = false;
    state.reviews = [review("r1", "buyer", 5, "Great.")];
    state.sold = 4;
    state.calls = [];
    const off = show();
    await settle();
    expect(off.container.innerHTML).toBe("");
    expect(state.calls).toEqual([]);
  });

  it("a failed read says so in words, and Try again reads both again", async () => {
    state.reviews = [review("r1", "buyer", 5, "Great.")];
    state.sold = 3;
    state.failSold = 1;
    show();
    expect(await screen.findByText("We couldn't load their Declutter sales and reviews.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    const section = await screen.findByRole("region", { name: /^Declutter reviews/ });
    expect(section).toHaveTextContent("Great.");
    expect(section.querySelector("[data-profile-sold]")).toHaveTextContent("3 sold");
  });

  it("A3-75: each review shown has Report, which opens the report form for that review", async () => {
    state.reviews = [review("r1", "buyer", 2, "Rude.", []), review("r3", "seller", 3, "Late.", [])];
    show();
    const buttons = await screen.findAllByRole("button", { name: "Report" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-type", "declutter_review");
    expect(dialog).toHaveAttribute("data-id", "r1");
  });

  describe("owner 12-10: the Sold grid", () => {
    const sold = (n: number, kind: "declutter" | "elsewhere", day: number, photo = true) => ({
      item_id: `i${n}`, title: `${kind === "declutter" ? "Declutter sale" : "Sold elsewhere"} ${n}`, price_cents: 1000 + n,
      sold_at: `2026-11-${String(day).padStart(2, "0")}T15:00:00Z`, cover_path: photo ? `s1/declutter/i${n}/a.jpg` : null,
    });
    const grid = () => waitFor(() => {
      const g = document.querySelector("[data-profile-sold-items]");
      expect(g).not.toBeNull();
      return g!;
    });

    it("shows both Declutter sales and sold-elsewhere items, newest first, with photo, title, price and date; the count matches", async () => {
      state.soldItems = [sold(1, "elsewhere", 28), sold(2, "declutter", 20), sold(3, "elsewhere", 5, false)];
      state.sold = 3;
      show();
      const g = await grid();
      const cards = [...g.querySelectorAll("[data-sold-item]")];
      expect(cards).toHaveLength(3);
      expect(cards.map((c) => c.querySelector("[title]")?.textContent)).toEqual(["Sold elsewhere 1", "Declutter sale 2", "Sold elsewhere 3"]);
      expect(cards[0].querySelector("img")?.getAttribute("src")).toContain("s1/declutter/i1/a.jpg");
      expect(cards[2].querySelector("img")).toBeNull();
      expect(cards[0]).toHaveTextContent("Sold Nov 28");
      expect(cards[0]).toHaveTextContent("$");
      // The heading's "N sold" and the grid are the same server rows: 3 and 3.
      expect(document.querySelector("[data-profile-sold]")).toHaveTextContent("3 sold");
      expect(state.calls).toContainEqual(["declutter_seller_sold_items", { p_seller_id: "u1", p_limit: 12 }]);
      expect(g.querySelector("[data-profile-sold-all]")).toBeNull();
      expect(g.querySelector("a")).toBeNull();
    });

    it("nothing private: a card renders only the public fields even if the server sent more", async () => {
      state.soldItems = [{ ...sold(1, "declutter", 2), buyer_id: "buyer-secret", total_cents: 777, address: "12 Secret Ln", buyer_name: "Bobby Buyer" }];
      state.sold = 1;
      show();
      const g = await grid();
      expect(g).toHaveTextContent("Declutter sale 1");
      expect(g.textContent).not.toMatch(/buyer-secret|Secret Ln|Bobby|7\.77/);
    });

    it("twelve at first; See all reads the rest (limit 200) and Show fewer goes back", async () => {
      state.soldItems = Array.from({ length: 15 }, (_, i) => sold(i + 1, i % 2 ? "declutter" : "elsewhere", 28 - i));
      state.sold = 15;
      show();
      const all = await screen.findByRole("button", { name: "See all" });
      expect(document.querySelectorAll("[data-sold-item]")).toHaveLength(12);
      fireEvent.click(all);
      await waitFor(() => expect(document.querySelectorAll("[data-sold-item]")).toHaveLength(15));
      expect(state.calls).toContainEqual(["declutter_seller_sold_items", { p_seller_id: "u1", p_limit: 200 }]);
      fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
      await waitFor(() => expect(document.querySelectorAll("[data-sold-item]")).toHaveLength(12));
    });

    it("the list read not deployed yet: the sold line stays, no grid, no error", async () => {
      state.soldItems = "missing";
      state.sold = 2;
      show();
      await screen.findByRole("region", { name: "Declutter" });
      await settle();
      expect(document.querySelector("[data-profile-sold]")).toHaveTextContent("2 sold");
      expect(document.querySelector("[data-profile-sold-items]")).toBeNull();
      expect(screen.queryByText(/couldn't load/)).toBeNull();
      // Not an error (which the query cache would log as a defect): the read answers null until it is deployed.
      await expect(fetchSellerSoldItems("u1")).resolves.toBeNull();
    });
  });
});
