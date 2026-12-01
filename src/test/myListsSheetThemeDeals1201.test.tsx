/**
 * Audit 12-1 #20: in the My lists sheet a Holiday Deals card and a Monster Jam pick showed the generic gift icon and no
 * price, while a Her pick showed its photo and price (owner rule: photo + price on every item). The sheet looked a gift
 * up only in Her/Him/Kids; it now resolves each saved gift from the guide it was saved on, as /gift-guides/my-list does.
 *
 * @mutate src/pages/info/giftGuides/ManageList.tsx | const known = (href: string) => items.find((w) => w.href === href); | const known = (href: string) => (href ? undefined : items[0]);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/toast", () => ({ successToast: vi.fn(), errorToast: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));

import { MyWishList } from "@/pages/info/giftGuides/ManageList";
import { addToWishList, resetGiftListForTests } from "@/pages/info/giftGuides/giftList";
import { guideBySlug, loadGuidePicks } from "@/content/giftGuideCatalog";
import { DEALS_SLUG } from "@/content/giftGuideDeals.mjs";
import deals from "@/content/giftGuideDeals.json";
import { showsPrice } from "@/components/giftGuides/PickPrice";

// The host, not a substring: "amazon.com" anywhere in a URL is not an Amazon link (giftGuideCoverPins1121's amazonHost).
const amazonHost = (href: string) => {
  try {
    return /(^|\.)amazon\.com$/.test(new URL(href).hostname);
  } catch {
    return false; // not an absolute URL, so not an Amazon link
  }
};

beforeEach(() => {
  window.localStorage.clear();
  resetGiftListForTests();
});
afterEach(() => cleanup());

describe("My lists sheet: theme and deal picks show photo and price (audit 12-1 #20)", () => {
  it("a Monster Jam pick and a Holiday Deals card each draw a photo; the pick also its price", async () => {
    await loadGuidePicks("monster-jam");
    const picks = guideBySlug("monster-jam")?.picks ?? [];
    expect(picks.length).toBeGreaterThan(5);
    const mj = picks.find((p) => p.image && showsPrice(p) && !amazonHost(p.href));
    expect(mj).toBeTruthy();
    const deal = (deals as { href: string; image?: string; item?: string; brand: string }[]).find((d) => d.image);
    expect(deal).toBeTruthy();
    addToWishList({ href: mj!.href, name: mj!.name, guide: "monster-jam" });
    addToWishList({ href: deal!.href, name: deal!.item ?? deal!.brand, guide: DEALS_SLUG });

    const { container } = render(<MemoryRouter><MyWishList onLeave={() => {}} /></MemoryRouter>);
    const rows = () => [...container.querySelectorAll("[data-mylists-me-item]")];
    await waitFor(() => {
      expect(rows()).toHaveLength(2);
      for (const r of rows()) expect(r.querySelector("img.gg-thumb"), r.textContent ?? "").not.toBeNull();
    });
    expect(container.querySelectorAll("[data-list-gift-icon]")).toHaveLength(0);
    expect(rows()[0].querySelector(".gg-mylists-price")?.textContent).toMatch(/\$\d/);
  });
});
