/**
 * e2e-real-backend, chromium-anon-surface (red on main from 11-24; run 46792533971 on 12-01): the landing read the
 * Declutter grid on EVERY visit, scrolled or not. The spot sits about 510px under the fold (measured 12-01, top at
 * 1356 on a 390x844 screen and 1342 on 1440x900), inside the 600px "near the screen" margin, so a visitor who never
 * scrolled still cost three reads and six photo requests: 15 backend requests on the four-test anon walk against a
 * budget of 11 (measured locally on the same walk, read-only: ~/.lh-shots/fix-main-reds-e2e-1201/base-budget1.log).
 * The near margin now counts only once the visitor has scrolled; until then the spot must be on the screen itself.
 *
 * @mutate src/components/landing/FreshDeclutterSection.tsx |       if (window.scrollY > 0) watchNear(); |       if (true) watchNear();
 * @mutate src/components/landing/FreshDeclutterSection.tsx |       if (!cancelled && !started) watchWithin(FRESH_NEAR); |       void watchWithin;
 * @mutate src/components/landing/FreshDeclutterSection.tsx |       watchWithin("0px"); |       void 0;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const reads = vi.hoisted(() => ({ popular: 0, pool: 0 }));
vi.mock("@/integrations/supabase/client", () => {
  const row = { id: "i1", title: "Oak dresser", category: "furniture", condition_stars: 4, porch_ok: true, price_cents: 4000, current_price_cents: 4000, area_label: "Mid City", live_at: "2026-11-04T10:00:00Z" };
  const chain = () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => {
      reads.pool++;
      return Promise.resolve({ data: [row], error: null }).then(ok);
    };
    return q;
  };
  const storage = { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.invalid/${p}` } }) }) };
  const rpc = async () => {
    reads.popular++;
    return { data: [{ ...row, photo_path: "u/declutter/i1/a.jpg" }], error: null };
  };
  return { supabase: { from: chain, storage, rpc } };
});
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));

import { FreshDeclutterSection, forgetRecentFreshItems, FRESH_NEAR } from "./FreshDeclutterSection";

/** How far under the fold the spot sits in this test; each watcher is told "on screen" only when its margin reaches it. */
const place = { below: 510 };
const margins: string[] = [];
class Watcher {
  private reach: number;
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void, opts?: { rootMargin?: string }) {
    margins.push(opts?.rootMargin ?? "0px");
    this.reach = parseInt(opts?.rootMargin ?? "0", 10) || 0;
  }
  observe() { this.cb([{ isIntersecting: place.below <= this.reach }]); }
  disconnect() {}
}
const settle = () => new Promise((r) => setTimeout(r, 120));

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", Watcher);
  Object.assign(reads, { popular: 0, pool: 0 });
  margins.length = 0;
  place.below = 510;
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  forgetRecentFreshItems();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the landing's Declutter grid is not read for a visitor who never scrolls", () => {
  it("the near margin is still about a screen ahead", () => {
    expect(FRESH_NEAR).toBe("600px 0px");
  });

  it("510px under the fold and no scroll: nothing is read", async () => {
    render(<MemoryRouter><FreshDeclutterSection /></MemoryRouter>);
    await settle();
    expect(reads).toEqual({ popular: 0, pool: 0 });
    expect(margins).toEqual(["0px"]);
    expect(screen.queryByTestId("landing-fresh-declutter-list")).toBeNull();
  });

  it("the first scroll starts the near watch and the grid is read once, however many scroll events follow", async () => {
    render(<MemoryRouter><FreshDeclutterSection /></MemoryRouter>);
    await settle();
    // Scroll events do not bubble: one from a scrolling box inside the page counts as well as the window's.
    document.body.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    expect(await screen.findByTestId("landing-fresh-declutter-list", {}, { timeout: 4000 })).toBeTruthy();
    await settle();
    expect(reads).toEqual({ popular: 1, pool: 1 });
    expect(margins).toEqual(["0px", FRESH_NEAR]);
  });

  it("opened already scrolled (a link to #declutter, a restored scroll): the near watch starts at once", async () => {
    Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
    render(<MemoryRouter><FreshDeclutterSection /></MemoryRouter>);
    expect(await screen.findByTestId("landing-fresh-declutter-list", {}, { timeout: 4000 })).toBeTruthy();
    expect(reads).toEqual({ popular: 1, pool: 1 });
  });

  it("on the screen itself with no scroll (a tall window): read at once", async () => {
    place.below = 0;
    render(<MemoryRouter><FreshDeclutterSection /></MemoryRouter>);
    expect(await screen.findByTestId("landing-fresh-declutter-list", {}, { timeout: 4000 })).toBeTruthy();
    expect(reads).toEqual({ popular: 1, pool: 1 });
    expect(margins).toEqual(["0px"]);
  });

  it("leaving before any scroll stops listening: a later scroll reads nothing", async () => {
    render(<MemoryRouter><FreshDeclutterSection /></MemoryRouter>);
    await settle();
    cleanup();
    window.dispatchEvent(new Event("scroll"));
    await settle();
    expect(reads).toEqual({ popular: 0, pool: 0 });
    expect(margins).toEqual(["0px"]);
  });
});
