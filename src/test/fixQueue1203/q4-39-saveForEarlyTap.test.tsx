/**
 * Fix queue 12-03, unit Q4-39, FTU-1016 (review 12-4): a heart tapped on a guide page before the Save for someone
 * picker has loaded (it waits for whenPageSettled) opens the picker for that gift, and never saves it silently to My
 * Wish List. Here the page never settles, so only the tap can start the picker's chunk.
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
  window.localStorage.clear();
  resetPlanStoreForTests();
  resetGiftListForTests();
  resetHintsForTests();
  resetFirstHeartForTests();
  setPlanViewer(null);
});
afterEach(() => cleanup());

describe("Q4-39: Save for someone on a fast first tap", () => {
  it("FTU-1016: a heart tapped before the picker has mounted opens the sheet for that gift; My Wish List stays empty", async () => {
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
    expect(giftListNow().picks).toHaveLength(0);
    const sheet = await waitFor(() => {
      const s = document.querySelector<HTMLElement>("[data-savefor-picker]");
      expect(s).not.toBeNull();
      return s!;
    }, { timeout: 10_000 });
    expect(sheet.querySelector("[data-savefor-gift]")!.textContent).toBe(her[0].name);
    expect(sheet.querySelector("[data-savefor-me]")).not.toBeNull();
    expect(giftListNow().picks).toHaveLength(0);
    expect(heart.getAttribute("aria-pressed")).toBe("false");
  }, 20_000);
});
