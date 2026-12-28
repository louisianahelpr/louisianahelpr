/**
 * Audit 12-27 PUB-15: a Spanish reader's first visit to Swipe, the planner, the name draw or the banners often kept
 * English words under a Spanish cover: the guides' Spanish arrives after the first paint, and only the shared frame
 * redrew. Each page now redraws its own words. The giveaway pages are English only and say so in Spanish.
 *
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx |   useGuideWords(); // PUB-15 |   // PUB-15
 * @mutate src/pages/info/giftGuides/fun/GiftPlanner.tsx |   useGuideWords(); // PUB-15 |   // PUB-15
 * @mutate src/pages/info/giftGuides/fun/SecretSanta.tsx |   useGuideWords(); // PUB-15 |   // PUB-15
 * @mutate src/pages/info/giftGuides/printables/Printables.tsx |   useGuideWords(); // PUB-15 |   // PUB-15
 * @mutate src/pages/sponsor/SponsorPage.tsx | {lang === "es" ? <p | {lang === null ? <p
 */
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
// The Spanish words come only when the test says so: the first paint is always before them.
const gate = vi.hoisted(() => ({ open: () => {}, wait: Promise.resolve() }));
vi.mock("@/content/giftGuidesEs", async (original) => {
  const words = await original();
  await gate.wait;
  return words as object;
});

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  gate.wait = new Promise<void>((done) => { gate.open = done; });
});
afterEach(cleanup);

const PAGES: [string, () => Promise<{ default: ComponentType }>, string, string][] = [
  ["/gift-guides/swipe", () => import("@/pages/info/giftGuides/fun/SwipeGifts"), "[data-gift-fun]", "swipeLead"],
  ["/gift-guides/planner", () => import("@/pages/info/giftGuides/fun/GiftPlanner"), "[data-gift-fun]", "planLead"],
  ["/gift-guides/secret-santa", () => import("@/pages/info/giftGuides/fun/SecretSanta"), "[data-gift-fun]", "santaLead"],
  ["/gift-guides/printables/banners", () => import("@/pages/info/giftGuides/printables/Printables"), "[data-gift-fun]", ""],
];

describe("PUB-15: Spanish words that arrive late", () => {
  it.each(PAGES)("%s redraws its own words when they land", async (path, load, body) => {
    const { default: Page } = await load();
    const { setLang } = await import("@/lib/i18n/language");
    act(() => setLang("es"));
    const { container } = render(<MemoryRouter initialEntries={[path]}><Page /></MemoryRouter>);
    const words = () => container.querySelector(body)?.textContent ?? "";
    const before = words();
    expect(before.length).toBeGreaterThan(40);
    await act(async () => { gate.open(); });
    await waitFor(() => expect(words()).not.toBe(before), { timeout: 20_000 });
    expect(words()).toMatch(/ (de|para|los|las|un|una) /);
  }, 60_000);

  it("the giveaway pages say in Spanish that they are in English", async () => {
    const { SponsorChrome } = await import("@/pages/sponsor/SponsorPage");
    const { setLang } = await import("@/lib/i18n/language");
    const { container } = render(<MemoryRouter><SponsorChrome /></MemoryRouter>);
    expect(container.querySelector("[data-sponsor-in-english]")).toBeNull();
    act(() => setLang("es"));
    expect(container.querySelector("[data-sponsor-in-english]")?.textContent).toContain("Esta página está en inglés");
  }, 60_000);
});
