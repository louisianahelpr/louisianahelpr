/**
 * The gift card banner lives at the top of Post a job, not on /home, and its
 * X dismisses it for this set of gifts (owner, 2026-10-01: "remove it from
 * /home, put it at the top of Post a job, add an x on the right side").
 * Shown able to fail: with the dismissed check dropped, the X and private-mode tests red.
 * @mutate src/pages/post-job/GiftCardTeaser.tsx | if (count <= 0 \|\| dismissed === signature) return null; | if (count <= 0) return null;
 * Q2003 (owner 2026-11-03): at the 5-open-job cap the hint waits until a job closes; the cap notice shows alone.
 * @mutate src/pages/post-job/EntryChoice.tsx | {showGiftBanner && !atOpenJobLimit && giftCards.userId && | {showGiftBanner && giftCards.userId &&
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ComponentProps } from "react";

const gift = vi.hoisted(() => ({
  value: { userId: "user-1" as string | undefined, ids: ["g1", "g2"], settled: true, cards: [] as { id: string; amountCents: number; expiresAt: string | null; claimed: boolean }[] },
}));

vi.mock("@/hooks/useSpendableGiftCards", () => ({
  useSpendableGiftCards: () => gift.value,
}));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => [], usePostedBefore: () => false }));
vi.mock("./useDraftCheckoutState", () => ({ useDraftCheckout: () => ({ state: null, settled: true }) }));
vi.mock("./OfferToSavedHelpr", () => ({
  useSavedHelpersLite: () => ({ data: [], fetchStatus: "idle", status: "success" }),
  OfferToSavedHelpr: () => null,
}));
vi.mock("@/components/postjob/AiJobBuilder", () => ({ AiJobBuilder: () => null }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));

import { EntryChoice } from "./EntryChoice";
import { giftBannerDismissKey } from "./GiftCardTeaser";

type Form = ComponentProps<typeof EntryChoice>["form"];
const form = {
  draftLoaded: true,
  hasDraft: false,
  openJobCount: 0,
  entryPanel: null,
  setEntryPanel: vi.fn(),
  startFresh: vi.fn(),
  setStep: vi.fn(),
  useTemplate: vi.fn(),
  applyAiJob: vi.fn(),
  applyTemplateFields: vi.fn(),
  loadDraftAndContinue: vi.fn(),
} as unknown as Form;

const renderEntry = (url = "/post-job") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <EntryChoice form={form} />
    </MemoryRouter>,
  );

const banner = () => screen.queryByText(/Helpr gift cards? waiting for you/);

describe("gift card banner", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    gift.value = { userId: "user-1", ids: ["g1", "g2"], settled: true, cards: [] };
  });

  it("renders at the top of Post a job's entry screen, linking to the gift tab", () => {
    renderEntry();
    expect(banner()).toHaveTextContent("2 Helpr gift cards waiting for you");
    expect(screen.getByRole("link", { name: "See them" })).toHaveAttribute("href", "/profile?tab=gift_card&show=received");
    // Top of the column, right under the first screen's question (owner 2026-10-21), above the group grid (JA-41).
    const q = screen.getByRole("heading", { name: "What do you need done?" });
    const first = screen.getByRole("region", { name: "Category groups" });
    expect(q.compareDocumentPosition(banner()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banner()!.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Q2003: waits at the 5-open-job cap (the cap notice shows alone) and comes back once a job closes", () => {
    for (const [count, shown] of [[5, false], [6, false], [4, true]] as const) {
      cleanup();
      render(
        <MemoryRouter initialEntries={["/post-job"]}>
          <EntryChoice form={{ ...form, openJobCount: count } as Form} />
        </MemoryRouter>,
      );
      expect(banner() !== null).toBe(shown);
      expect(screen.queryByText(/You have \d+ jobs waiting for a Helpr/) !== null).toBe(!shown);
    }
  });

  it("stays out of the way while a gift is already being spent (?gift_card=)", () => {
    renderEntry("/post-job?gift_card=g1");
    expect(banner()).toBeNull();
  });

  it("is not on /home: the Dashboard and its feed no longer render it", () => {
    for (const f of ["src/pages/home/Dashboard.tsx", "src/components/dashboard/BrowseTasksFeed.tsx", "src/pages/home/useDashboardSideQueries.ts"]) {
      const src = readFileSync(resolve(process.cwd(), f), "utf8");
      expect(src.length, `${f}: inventory floor: the file was read`).toBeGreaterThan(2500);
      expect(src, f).not.toMatch(/GiftCardTeaser|useSpendableGiftCards|giftCardCount|gift_cards/);
    }
  });

  it("the X hides it, and it stays hidden on the next visit", () => {
    renderEntry();
    const x = screen.getByRole("button", { name: "Dismiss" });
    expect(x.className).toMatch(/\bw-11\b/);
    expect(x.className).toMatch(/\bh-11\b/);
    fireEvent.click(x);
    expect(banner()).toBeNull();
    expect(localStorage.getItem(giftBannerDismissKey("user-1"))).toBe("g1,g2");
    cleanup();
    renderEntry();
    expect(banner()).toBeNull();
  });

  it("a NEW gift card brings it back; another user's dismissal does not hide it", () => {
    localStorage.setItem(giftBannerDismissKey("user-1"), "g1,g2");
    gift.value = { userId: "user-1", ids: ["g1", "g2", "g3"], settled: true, cards: [] };
    renderEntry();
    expect(banner()).toHaveTextContent("3 Helpr gift cards waiting for you");
    cleanup();
    gift.value = { userId: "user-2", ids: ["g1", "g2"], settled: true, cards: [] };
    renderEntry();
    expect(banner()).not.toBeNull();
  });

  it("survives storage that throws (private mode)", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      renderEntry();
      expect(banner()).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
      expect(banner()).toBeNull();
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});
