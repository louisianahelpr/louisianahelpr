/**
 * PD-009 (2026-12-10, nightly-red #3813): the guest landing stopped letting go of old pages after 0 open jobs on prod
 * (2026-12-06). With no job, LiveJobsSection draws nothing and the Declutter spot's top sits exactly on the fold under the
 * one-screen phone hero. IntersectionObserver calls an edge-adjacent target "intersecting" with a ratio of 0, so the
 * grid read 3 tables and 6 photos on every landing visit with no scroll (e2e-real-backend's anon-surface walk: 16
 * requests over 4 tests, perTest 4 against its 2.8 budget), and a route change while those photos were still loading
 * kept the whole old landing (CI: 324-358 detached nodes, "pending=1"; local build with 8 s photo responses: 435).
 *
 *   1. FreshDeclutterSection reads only for a spot that is really on screen (ratio > 0), never for one touching the
 *      fold. Local build after, 2026-12-10: 7 requests over 4 tests (1.8), 0 detached nodes at lap 3.
 *   2. FreshDeclutterStrip calls off a photo still loading as it leaves, WHILE the image is still in the page (a layout
 *      effect). Doing it after the image is out of the page keeps it for good (Chromium re-adds it to the document's
 *      viewport listeners): the scroll-then-leave walk read 761 detached nodes that way, 0 with the layout effect.
 *
 * @mutate src/components/landing/FreshDeclutterSection.tsx | e.isIntersecting && e.intersectionRatio !== 0 | e.isIntersecting
 * @mutate src/components/landing/FreshDeclutterStrip.tsx |         if (!img.complete) img.removeAttribute("src"); |         void img;
 * @mutate src/components/landing/FreshDeclutterStrip.tsx | import { useLayoutEffect, useRef } from "react"; | import { useEffect as useLayoutEffect, useRef } from "react";
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const reads = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const never = new Promise(() => {});
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "eq", "order", "limit", "in"]) chain[k] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => never.then(res);
  return {
    supabase: {
      rpc: (...a: unknown[]) => (reads.rpc(...a), never),
      from: (...a: unknown[]) => (reads.from(...a), chain),
    },
  };
});

import { FreshDeclutterSection, forgetRecentFreshItems, type FreshItem } from "@/components/landing/FreshDeclutterSection";
import FreshDeclutterStrip from "@/components/landing/FreshDeclutterStrip";

let ratio = 0;
class Observer {
  constructor(private cb: (e: Partial<IntersectionObserverEntry>[]) => void) {}
  observe() {
    this.cb([{ isIntersecting: true, intersectionRatio: ratio }]);
  }
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", Observer);
  forgetRecentFreshItems();
  reads.rpc.mockClear();
  reads.from.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Long enough for the read's dynamic imports to resolve (the "on screen" case below reads well inside it).
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 500)));

describe("PD-009: the landing's Declutter grid does not read at the fold", () => {
  it("a spot only touching the fold (ratio 0) reads nothing", async () => {
    ratio = 0;
    expect(document.readyState).toBe("complete");
    render(<MemoryRouter><FreshDeclutterSection /></MemoryRouter>);
    await settle();
    expect(reads.rpc).not.toHaveBeenCalled();
    expect(reads.from).not.toHaveBeenCalled();
  });

  it("a spot really on screen reads the listings (the check can see a read)", async () => {
    ratio = 0.25;
    render(<MemoryRouter><FreshDeclutterSection /></MemoryRouter>);
    await settle();
    expect(reads.rpc.mock.calls.length + reads.from.mock.calls.length).toBeGreaterThan(0);
  });
});

describe("PD-009: a photo still loading is called off while it is still in the page", () => {
  const item = (n: number): FreshItem => ({
    id: `i${n}`, title: `Item ${n}`, category: "other", condition_stars: 4, porch_ok: false, price_cents: 1000,
    current_price_cents: 1000, area_label: "Delcambre", photo: `https://x.test/p${n}.jpg`, photoFull: null,
  });

  it("unmounting drops the src of each unfinished photo, with the image still connected", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    const connectedAtDrop: boolean[] = [];
    const remove = Element.prototype.removeAttribute;
    vi.spyOn(Element.prototype, "removeAttribute").mockImplementation(function (this: Element, name: string) {
      if (this instanceof HTMLImageElement && name === "src") connectedAtDrop.push(this.isConnected);
      return remove.call(this, name);
    });
    const { container, unmount } = render(<MemoryRouter><FreshDeclutterStrip items={[1, 2, 3, 4].map(item)} /></MemoryRouter>);
    const imgs = Array.from(container.querySelectorAll("img"));
    // Inventory floor: the grid really drew photos.
    expect(imgs.length).toBeGreaterThan(3);
    unmount();
    expect(imgs.every((i) => !i.hasAttribute("src"))).toBe(true);
    expect(connectedAtDrop).toHaveLength(imgs.length);
    expect(connectedAtDrop.every(Boolean)).toBe(true);
  });

  it("a photo that finished loading keeps its src", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    const { container, unmount } = render(<MemoryRouter><FreshDeclutterStrip items={[item(1), item(2)]} /></MemoryRouter>);
    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs.length).toBeGreaterThan(1);
    unmount();
    expect(imgs.every((i) => i.hasAttribute("src"))).toBe(true);
  });
});
