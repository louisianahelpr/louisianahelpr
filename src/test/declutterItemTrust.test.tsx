/*
 * GUARD (owner 11-07, after reviewing Vinted): the Declutter item page shows
 *   - "Listed 3 min ago" beside the condition;
 *   - the seller's trust badges from real data with honest bars and NO badge when the data is thin ("5 items for sale"
 *     at 5+ for sale, DEC-058: a count, never "Lists often", which contradicted the occasional-sale statement; "On-time handovers" only on the server's yes, "Active today" only for the server's "today" band);
 *   - a "Bundle and save" box only when the seller's bundle discount can apply here, pointing at the bundle flow;
 *   - "Free porch pickup" first on the where-line where porch pickup applies;
 *   - SPEED: the badges and the "More from this seller" / "Similar items" rows are read only after the item has
 *     painted, and guests see the rows too.
 * Server rule for "On-time handovers": src/test/pglite/declutterSellerOnTimeHandovers.pglite.mjs.
 */
// @mutate src/lib/declutter/sellerBadges.ts | if (s.othersForSale !== null && s.othersForSale + 1 >= FOR_SALE_FROM) | if (s.othersForSale !== null)
// @mutate src/lib/declutter/sellerBadges.ts |     const n = s.othersForSale + 1; |     const n = s.othersForSale;
// @mutate src/lib/i18n/enItemPage.ts | "ip.badge.forSale": "{n} items for sale", | "ip.badge.forSale": "Lists often",
// @mutate src/lib/declutter/sellerBadges.ts | if (s.onTime === true) | if (s.onTime !== false)
// @mutate src/lib/declutter/sellerBadges.ts |   return band === "today" ? wordInLang("ip.badge.active", "Active today") : null; |   return band ? wordInLang("ip.badge.active", "Active today") : null;
// @mutate src/lib/declutter/sellerBadges.ts |   if (ms < HOUR) { const n = Math.floor(ms / MIN); |   if (ms < HOUR) { const n = Math.floor(ms / HOUR);
// @mutate src/components/declutter/SellerTrustBadges.tsx | queryFn: () => fetchOnTimeHandovers(sellerId), enabled: after, | queryFn: () => fetchOnTimeHandovers(sellerId), enabled: true,
// @mutate src/components/declutter/DeclutterBundleRow.tsx |   if (!summary.offer) return null; |   if (false) return null;
// @mutate src/components/declutter/DeclutterItemView.tsx |           {afterPaint ? ( |           {true ? (
// @mutate src/components/declutter/DeclutterItemView.tsx | <DeclutterItemRows item={it} viewerId={user?.id ?? null} | <DeclutterItemRows item={it} viewerId={user!.id}
// @mutate src/components/declutter/DeclutterItemView.tsx | {forSale && listedAgo(it.live_at) && (\n                <li data-item-listed="" | {false && listedAgo(it.live_at) && (\n                <li data-item-listed=""
// @mutate src/components/declutter/DeclutterItemView.tsx | {it.porch_ok !== false && <span data-item-porch-free=""> | {false && <span data-item-porch-free="">
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const reads = vi.hoisted(() => ({ onTime: 0, seen: 0, more: 0, onTimeAnswer: true as boolean | null, seenAnswer: null as ActiveBand | null, others: 4 }));
vi.mock("@/lib/declutter/sellerBadges", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerBadges")>()),
  fetchOnTimeHandovers: async () => { reads.onTime++; return reads.onTimeAnswer; },
  fetchActiveBand: async () => { reads.seen++; return reads.seenAnswer; },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchSellerLiveCount: async () => 267,
  fetchSellerItems: async () => { reads.more++; return Array.from({ length: reads.others }, (_, i) => ({ id: `o${i}`, status: "live" })); },
}));

import { activeToday, listedAgo, sellerBadges } from "@/lib/declutter/sellerBadges";
import type { ActiveBand } from "@/lib/activeBand";
import { SellerTrustBadges } from "@/components/declutter/SellerTrustBadges";
import { BundleSaveBox } from "@/components/declutter/DeclutterBundleRow";

const NOW = new Date("2026-11-07T18:00:00Z");
const minus = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe("listed and active words", () => {
  it("says how fresh a listing is, and nothing for none or over two months", () => {
    expect(listedAgo(minus(20_000), NOW)).toBe("Listed just now");
    expect(listedAgo(minus(3 * 60_000), NOW)).toBe("Listed 3 min ago");
    expect(listedAgo(minus(5 * 3_600_000), NOW)).toBe("Listed 5 h ago");
    expect(listedAgo(minus(30 * 3_600_000), NOW)).toBe("Listed yesterday");
    expect(listedAgo(minus(4 * 86_400_000), NOW)).toBe("Listed 4 days ago");
    expect(listedAgo(minus(15 * 86_400_000), NOW)).toBe("Listed 2 weeks ago");
    expect(listedAgo(minus(70 * 86_400_000), NOW)).toBeNull();
    expect(listedAgo(null, NOW)).toBeNull();
  });

  it("says Active today only for the server's 'today' band (a sign-in is not a visit: older says nothing)", () => {
    expect(activeToday("today")).toBe("Active today");
    expect(activeToday("this_week")).toBeNull();
    expect(activeToday(null)).toBeNull();
  });
});

describe("seller badges: honest bars, none when thin", () => {
  it("'5 items for sale' at 5 for sale (this one and 4 more), not at 4; never 'Lists often' (DEC-058)", () => {
    expect(sellerBadges({ othersForSale: 4, onTime: null, activeBand: null }).map((b) => b.label)).toEqual(["5 items for sale"]);
    expect(sellerBadges({ othersForSale: 11, onTime: null, activeBand: null }).map((b) => b.label)).toEqual(["12 items for sale"]);
    for (const f of ["src/lib/i18n/enItemPage.ts", "src/lib/i18n/esItemPage.ts", "src/lib/declutter/sellerBadges.ts"]) {
      expect(blankComments(readFileSync(f, "utf8"))).not.toMatch(/Lists often|Publica seguido/);
    }
    expect(sellerBadges({ othersForSale: 3, onTime: null, activeBand: null })).toEqual([]);
    expect(sellerBadges({ othersForSale: null, onTime: null, activeBand: null })).toEqual([]);
  });

  it("On-time handovers only on the server's yes; nothing for no or not deployed", () => {
    expect(sellerBadges({ othersForSale: 0, onTime: true, activeBand: null }).map((b) => b.label)).toEqual(["On-time handovers"]);
    expect(sellerBadges({ othersForSale: 0, onTime: false, activeBand: null })).toEqual([]);
    expect(sellerBadges({ othersForSale: 0, onTime: null, activeBand: null })).toEqual([]);
  });

  it("the card reads nothing before the page has painted, then shows the badges that clear their bars", async () => {
    reads.onTime = reads.seen = reads.more = 0;
    reads.onTimeAnswer = true;
    reads.seenAnswer = "today";
    reads.others = 4;
    const { rerender, container } = wrap(<SellerTrustBadges sellerId="s1" itemId="i1" after={false} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(reads.onTime + reads.seen + reads.more).toBe(0);
    expect(container.querySelector("[data-seller-badges]")).toBeNull();
    rerender(<QueryClientProvider client={new QueryClient()}><SellerTrustBadges sellerId="s1" itemId="i1" after /></QueryClientProvider>);
    await waitFor(() => expect(container.querySelectorAll("[data-seller-badge]").length).toBe(3));
    expect([...container.querySelectorAll("[data-seller-badge]")].map((b) => b.textContent)).toEqual(["5 items for sale", "On-time handovers", "Active today"]);
  });

  it("thin data: no badges at all", async () => {
    reads.onTimeAnswer = false;
    reads.seenAnswer = null;
    reads.others = 1;
    const { container } = wrap(<SellerTrustBadges sellerId="s2" itemId="i2" after />);
    await waitFor(() => expect(reads.more).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-seller-badges]")).toBeNull();
  });
});

describe("Bundle and save", () => {
  const summary = { count: 3, capped: false, firstName: "Marie", free: false, pickup: true, offer: "Buy 2+, get 10% off" };
  it("shows when the seller's bundle discount applies, and points at the seller's items", () => {
    wrap(<BundleSaveBox summary={summary} />);
    expect(screen.getByRole("heading", { name: "Bundle and save" })).toBeTruthy();
    // FTU-0778: the box says the one rule (Buy now on each joins one checkout) and how the ask differs.
    expect(screen.getByText("Marie's deal: Buy 2+, get 10% off. Tap Buy now on each item you want: they go into one checkout, with one pickup and one payment.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "See Marie's items" })).toBeTruthy();
  });
  it("no box without a discount", () => {
    const { container } = wrap(<BundleSaveBox summary={{ ...summary, offer: null }} />);
    expect(container.querySelector("[data-bundle-save]")).toBeNull();
  });
});

describe("the item page wiring", () => {
  const src = blankComments([readFileSync("src/components/declutter/DeclutterItemView.tsx", "utf8"), readFileSync("src/components/declutter/declutterItemLazy.tsx", "utf8"), readFileSync("src/components/declutter/useItemSellerReads.ts", "utf8")].join("\n"));
  it("reads below-the-fold only after the item and photos paint; guests see the rows", () => {
    expect(src).toMatch(/const afterPaint = useAfterPaint\(!!item\.data && !photos\.isLoading\);/);
    // DEC-042 (fix queue Q1-16): the rows' mount (the bundle box's scroll target) is drawn from the first paint; the rows
    // themselves still mount only after it.
    expect(src).toMatch(/\{!isSeller && \(\s*<div id="declutter-more-from-seller"[^>]*>\s*\{afterPaint \? \(\s*<Suspense fallback=\{<div className="min-h-48" aria-hidden="true" \/>\}>\s*<DeclutterItemRows item=\{it\} viewerId=\{user\?\.id \?\? null\}/);
    expect(src).toMatch(/<SellerTrustBadges sellerId=\{it\.seller_id\} itemId=\{it\.id\} after=\{afterPaint\} \/>/);
  });
  // Design audit 11-17 #17 put "Listed 1 week ago" in the grey where-line; owner 11-20 #5 made that ONE icon row under the
  // condition chip: Buyer protection, then the place with porch pickup, then Listed last.
  it("one meta row under the chip: protection, place + porch pickup, Listed last; the bundle box", () => {
    const meta = src.slice(src.indexOf('data-item-meta=""'), src.indexOf("</ul>", src.indexOf('data-item-meta=""')));
    const at = (s: string) => meta.indexOf(s);
    expect(at("<li data-item-protected")).toBeGreaterThan(0);
    expect(at("<li data-item-where")).toBeGreaterThan(at("<li data-item-protected"));
    expect(at("<li data-item-listed")).toBeGreaterThan(at("<li data-item-where"));
    expect(meta).toMatch(/\{forSale && listedAgo\(it\.live_at\) && \(\s*<li data-item-listed=""/);
    expect(meta).toMatch(/<ShieldCheck [^>]*\/>\s*\{t\("ip\.buyerProtection"\)\}/);
    expect(meta).toMatch(/<MapPin [^>]*\/>/);
    expect(meta).toMatch(/<Clock [^>]*\/>/);
    expect(src.indexOf('data-item-meta=""')).toBeGreaterThan(src.indexOf('data-item-chips=""'));
    expect(src).toMatch(/<div className="flex flex-wrap items-center gap-2" data-item-chips="">\s*<ConditionChip stars=\{it\.condition_stars\} \/>/);
    expect(meta).toMatch(/\{it\.porch_ok !== false && <span data-item-porch-free="">\{`\$\{it\.area_label \|\| away \? " · " : ""\}\$\{t\("ip\.porchPickup"\)\}`\}<\/span>\}/);
    expect(src).toMatch(/<BundleSaveBox summary=\{bundle\} \/>/);
  });
});
