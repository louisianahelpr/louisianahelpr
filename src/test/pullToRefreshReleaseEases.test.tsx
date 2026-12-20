/**
 * Owner, 2026-12-20: "The release to refresh on the app is not smooth".
 *
 * Measured cause (origin/main f8b2d878bc): the indicator was an IN-FLOW box
 * rendered only while `isPulling || refreshing`, its height set from React
 * state. So (1) a release below the threshold set pulling=false in the same
 * render and the box UNMOUNTED: the content snapped up with no ease; (2) when
 * a refresh finished, refreshing=false unmounted it from 64px: another snap;
 * (3) during the drag every frame re-rendered the page that owns the hook and
 * changed a height, re-laying-out the whole list.
 *
 * The class: every page shares PullToRefreshWrapper + usePullToRefresh, so the
 * contract is pinned there. While the finger is down the content moves by
 * transform with NO transition (1:1 tracking) and nothing re-renders per move;
 * after touchend it EASES (transform transition) to the resting offset or back
 * to 0, never unmounts mid-motion, and Reduce Motion makes it instant.
 *
 * @mutate src/hooks/usePullToRefresh.ts | const tr = ms ? `transform ${ms}ms ${PTR_EASE}` : "none"; | const tr = "none";
 * @mutate src/hooks/usePullToRefresh.ts |     el.style.transition = "none";\n    el.style.willChange | el.style.willChange
 * @mutate src/hooks/usePullToRefresh.ts |     if (p) paintSettle(p, PTR_REST_PX); | if (p) paintDrag(p, PTR_REST_PX);
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticImpactForce: vi.fn() }));

import { usePullToRefresh, PTR_REST_PX, PTR_SETTLE_MS } from "@/hooks/usePullToRefresh";
import PullToRefreshWrapper from "@/components/PullToRefreshWrapper";
import { blankComments } from "@/test/helpers/blankNonCode";

let renders = 0;
function Page({ onRefresh }: { onRefresh: () => Promise<void> }) {
  renders++;
  const { containerRef, pullDistance, refreshing, isPulling, canTrigger } = usePullToRefresh({ onRefresh, threshold: 80 });
  return (
    <PullToRefreshWrapper ref={containerRef} pullDistance={pullDistance} refreshing={refreshing} isPulling={isPulling} canTrigger={canTrigger}>
      <div data-testid="content" data-refreshing={String(refreshing)}>list</div>
    </PullToRefreshWrapper>
  );
}

const touch = (el: Element, type: string, clientY: number) => {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "touches", { value: [{ clientY }] });
  el.dispatchEvent(ev);
};
const content = () => screen.getByTestId("content");
const scroller = () => content().parentElement as HTMLElement;
const indicator = () => scroller().querySelector<HTMLElement>("[data-ptr-indicator]");
const yOf = (el: HTMLElement) => /translate3d\(0(?:px)?, (-?[\d.]+)px/.exec(el.style.transform)?.[1];

async function drag(to: number) {
  await act(async () => touch(scroller(), "touchstart", 0));
  await act(async () => touch(scroller(), "touchmove", to));
  await waitFor(() => expect(yOf(content())).toBeDefined());
}
const release = () => act(async () => touch(scroller(), "touchend", 0));

const realMatchMedia = window.matchMedia;
function reduceMotion(on: boolean) {
  window.matchMedia = ((q: string) => ({ ...realMatchMedia(q), matches: on && q.includes("reduce") })) as typeof window.matchMedia;
}

beforeEach(() => {
  renders = 0;
  reduceMotion(false);
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
});

describe("pull-to-refresh: the release eases, the drag tracks 1:1", () => {
  it("inventory floor: every pull-to-refresh page mounts the one shared wrapper", () => {
    const mounts = execSync("git ls-files 'src/**/*.tsx'", { encoding: "utf8" })
      .split("\n")
      .filter((f) => f && !f.includes(".test.") && /<PullToRefreshWrapper\b/.test(readFileSync(join(process.cwd(), f), "utf8")));
    expect(mounts.length).toBeGreaterThan(5);
  });

  it("while the finger is down: transform on the content, transition none, no React render per move", async () => {
    render(<Page onRefresh={() => Promise.resolve()} />);
    await act(async () => touch(scroller(), "touchstart", 0));
    const before = renders;
    for (const y of [10, 20, 30, 40, 50, 60]) {
      await act(async () => touch(scroller(), "touchmove", y));
      await waitFor(() => expect(Number(yOf(content()))).toBe(y));
      expect(content().style.transition).toBe("none");
    }
    // One render when the indicator comes out; none per move after that.
    expect(renders - before).toBeLessThanOrEqual(2);
    // The indicator moves by transform too; its box height never follows the pull.
    expect(indicator()!.style.height).toBe(`${PTR_REST_PX}px`);
    expect(indicator()!.style.transform).toMatch(/^translate3d\(/);
  });

  it("a release below the threshold EASES back to 0 (no unmount, no snap), then clears", async () => {
    render(<Page onRefresh={() => Promise.resolve()} />);
    await drag(50);
    await release();
    expect(indicator(), "the indicator unmounted on release: the content snaps").not.toBeNull();
    expect(content().style.transition).toContain(`transform ${PTR_SETTLE_MS}ms`);
    expect(Number(yOf(content()))).toBe(0);
    // After the ease lands every inline style is dropped (no transform left to
    // become a containing block for position:fixed children).
    await waitFor(() => expect(content().style.transform).toBe(""), { timeout: PTR_SETTLE_MS + 500 });
    expect(content().style.transition).toBe("");
  });

  it("a release past the threshold eases to the resting offset, and back to 0 after the refresh", async () => {
    let finish!: () => void;
    render(<Page onRefresh={() => new Promise<void>((r) => { finish = r; })} />);
    await drag(200);
    await release();
    expect(content().getAttribute("data-refreshing")).toBe("true");
    expect(content().style.transition).toContain(`transform ${PTR_SETTLE_MS}ms`);
    expect(Number(yOf(content()))).toBe(PTR_REST_PX);
    await act(async () => finish());
    // Minimum spinner time, then the ease home — not an instant snap.
    await waitFor(() => expect(content().getAttribute("data-refreshing")).toBe("false"), { timeout: 1500 });
    expect(Number(yOf(content()))).toBe(0);
    expect(content().style.transition).toContain(`transform ${PTR_SETTLE_MS}ms`);
    await waitFor(() => expect(content().style.transform).toBe(""), { timeout: PTR_SETTLE_MS + 500 });
  });

  it("Reduce Motion: the release moves without a transition", async () => {
    reduceMotion(true);
    render(<Page onRefresh={() => Promise.resolve()} />);
    await drag(200);
    await release();
    expect(content().style.transition).toBe("none");
    expect(Number(yOf(content()))).toBe(PTR_REST_PX);
  });

  it("the wrapper never sizes or offsets anything from the pull (no layout per frame)", () => {
    const src = blankComments(readFileSync(join(process.cwd(), "src/components/PullToRefreshWrapper.tsx"), "utf8"));
    // The prop is still declared (callers pass it); the component body never reads it.
    expect(src.slice(src.indexOf("forwardRef<"))).not.toMatch(/pullDistance/);
    const hook = blankComments(readFileSync(join(process.cwd(), "src/hooks/usePullToRefresh.ts"), "utf8"));
    expect(hook).not.toMatch(/style\.(height|top|marginTop|paddingTop)\s*=/);
  });
});
