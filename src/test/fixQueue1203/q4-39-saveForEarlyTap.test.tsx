/**
 * Fix queue 12-03, unit Q4-39, FTU-1016 (review 12-4), with Q4-13 FTU-0906 / FTU-1499 (one heart, one job): before
 * the Save for someone picker has loaded (it waits for whenPageSettled), a heart does what it does after: an empty
 * heart saves to My Wish List at once, and a filled heart opens the picker for that gift (the tap hurries the picker's
 * chunk). Here the page never settles, so only the tap can start the picker's chunk.
 *
 * @mutate src/pages/info/giftGuides/saveForPeople.ts |     if (lazyHosts.size === 0) return false; |     return false;
 * @mutate src/pages/info/giftGuides/saveForPeople.ts |     lazyHosts.forEach((hurry) => hurry()); |     void lazyHosts;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/lib/pageSettled", async (orig) => ({ ...(await orig<typeof import("@/lib/pageSettled")>()), whenPageSettled: () => () => {} }));
vi.mock("@/lib/giftWishListOwnApi", async (orig) => ({ ...(await orig<typeof import("@/lib/giftWishListOwnApi")>()), claimShare: vi.fn(async () => undefined) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/lib/giftGuideFunApi", () => ({
  revealSecretSanta: vi.fn(),
  setSecretSantaWishList: vi.fn(),
  createSecretSanta: vi.fn(),
  SantaSaveError: class extends Error {},
  loadAccountPlan: vi.fn(),
  saveAccountPlan: vi.fn(async () => undefined),
}));
vi.mock("@/lib/giftWishListApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/giftWishListApi")>()),
  shareGiftLists: vi.fn(async () => "abcdef123456"),
  getSharedList: vi.fn(),
  getMyWishList: vi.fn(async () => null),
  saveWishList: vi.fn(async () => "abcdef123456"),
}));

import GiftGuides from "@/pages/info/GiftGuides";
import { guideBySlug, loadAllGuidePicks } from "@/content/giftGuideCatalog";
import { resetPlanStoreForTests, setPlanViewer } from "@/pages/info/giftGuides/fun/plannerStore";
import { giftListNow, resetGiftListForTests } from "@/pages/info/giftGuides/giftList";
import { resetHintsForTests } from "@/pages/info/giftGuides/GiftHint";
import { resetFirstHeartForTests } from "@/pages/info/giftGuides/GiftGuideHints";

await loadAllGuidePicks();

beforeEach(() => {
  // The prices were read in late November and go stale after 30 days (PRICE_MAX_AGE_DAYS): read them on a day they are fresh.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
  window.localStorage.clear();
  resetPlanStoreForTests();
  resetGiftListForTests();
  resetHintsForTests();
  resetFirstHeartForTests();
  setPlanViewer(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Q4-39: Save for someone on a fast first tap", () => {
  it("FTU-1016 FTU-0906: before the picker has mounted, an empty heart saves to My Wish List and a filled one opens the sheet for that gift", async () => {
    const her = guideBySlug("her")!.picks;
    const view = render(
      <MemoryRouter initialEntries={["/gift-guides/her"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    const heart = await waitFor(() => {
      const h = view.container.querySelector<HTMLButtonElement>("[data-gift-pick] [data-gift-heart]");
      expect(h).not.toBeNull();
      return h!;
    });
    // The page never settled, so the picker is not on the page yet.
    expect(document.querySelector("[data-savefor-ready]")).toBeNull();
    fireEvent.click(heart);
    // Same as after the picker loads: the gift is on My Wish List at once and no sheet opens by itself.
    expect(giftListNow().picks).toHaveLength(1);
    await waitFor(() => expect(heart.getAttribute("aria-pressed")).toBe("true"));
    expect(document.querySelector("[data-savefor-picker]")).toBeNull();
    // A filled heart opens the picker for that gift, even though the page never settled: the tap loads it.
    fireEvent.click(heart);
    const sheet = await waitFor(() => {
      const s = document.querySelector<HTMLElement>("[data-savefor-picker]");
      expect(s).not.toBeNull();
      return s!;
    }, { timeout: 10_000 });
    expect(sheet.querySelector("[data-savefor-gift]")!.textContent).toBe(her[0].name);
    expect(sheet.querySelector("[data-savefor-me]")).not.toBeNull();
    expect(giftListNow().picks).toHaveLength(1);
  }, 20_000);
});
