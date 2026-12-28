/**
 * SPQ-21 (audit 2026-12-28): Reduce Motion stops gliding scrolls everywhere, whoever asks for them.
 *
 * @mutate src/lib/calmScroll.ts |     ? { ...arg, behavior: "instant" } |     ? arg
 * @mutate src/lib/calmScroll.ts |   for (const name of ["scrollTo", "scrollBy", "scroll"]) wrap(window, name); |
 * @mutate src/components/ScrollToTop.tsx |   useEffect(() => installCalmScroll(), []); |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installCalmScroll } from "./calmScroll";

const reduce = (on: boolean) =>
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && /reduced-motion: reduce/.test(q), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));

let into: ReturnType<typeof vi.fn>;
let to: ReturnType<typeof vi.fn>;
let undo: () => void;
beforeEach(() => {
  into = vi.fn();
  to = vi.fn();
  Element.prototype.scrollIntoView = into as unknown as typeof Element.prototype.scrollIntoView;
  window.scrollTo = to as unknown as typeof window.scrollTo;
  undo = installCalmScroll();
});
afterEach(() => { undo(); vi.unstubAllGlobals(); });

describe("Reduce Motion", () => {
  it("on: a smooth scroll is an instant one, in a page and in a box", () => {
    reduce(true);
    document.body.scrollIntoView({ behavior: "smooth", block: "center" });
    window.scrollTo({ top: 0, behavior: "smooth" });
    expect(into).toHaveBeenCalledWith({ behavior: "instant", block: "center" });
    expect(to).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
  });

  it("off: nothing is changed; and turning it on is read at the next scroll", () => {
    reduce(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
    expect(to).toHaveBeenLastCalledWith({ top: 0, behavior: "smooth" });
    reduce(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
    expect(to).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" });
  });

  it("other calls keep every argument they were given", () => {
    reduce(true);
    window.scrollTo(0, 40);
    expect(to).toHaveBeenLastCalledWith(0, 40);
    document.body.scrollIntoView();
    expect(into.mock.lastCall).toEqual([]);
    document.body.scrollIntoView({ block: "start" });
    expect(into).toHaveBeenLastCalledWith({ block: "start" });
  });

  it("runs on every page", () => {
    const src = readFileSync(resolve(__dirname, "../components/ScrollToTop.tsx"), "utf8");
    expect(src.length).toBeGreaterThan(500);
    expect(src).toContain("  useEffect(() => installCalmScroll(), []);");
  });
});
