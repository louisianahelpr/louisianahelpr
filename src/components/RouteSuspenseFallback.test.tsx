// RouteSuspenseFallback — structural placeholder rendered while a lazy
// route chunk resolves. Bugs here either re-introduce a full-surface
// loading overlay (which tears down the perception of the persistent
// shell during a route transition — the exact regression TestFlight
// feedback flagged), drop the accessible live region (silent loading
// for screen readers), or throw and surface the route error boundary
// instead of the placeholder.

// @mutate src/components/RouteSuspenseFallback.tsx | <span className="sr-only">{wordInLang("home.loading", "Loading…")}</span>\n    <RouteWaitMark /> | <span className="sr-only">{wordInLang("home.loading", "Loading…")}</span>\n    <div aria-hidden="true" className="h-6 rounded-ds-sm motion-safe:animate-pulse" />\n    <RouteWaitMark />
// UI-01 (audit 12-25): Help, Find a Helpr, Shops, Post a job, Terms, 25 Days and Holidays were an empty white page for 1 to
// 4 seconds on a slow phone, between the boot loader and the page.
// @mutate src/components/RouteSuspenseFallback.tsx |     <RouteWaitMark />\n  </div>\n); |   </div>\n);
// @mutate src/components/RouteSuspenseFallback.tsx |  \|\| !!document.getElementById("boot-loader") | 
// @mutate src/components/RouteSuspenseFallback.tsx | wait.showing > 0 \|\| now - wait.leftAt < SAME_WAIT_MS | wait.showing > 0
// @mutate src/App.tsx | aria-busy="true"><RouteWaitMark bare /></div>; | aria-busy="true"></div>;
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { ROUTE_WAIT_PLAIN_MS, RouteSuspenseFallback, RouteWaitMark } from "./RouteSuspenseFallback";
import { blankComments } from "@/test/helpers/blankNonCode";

describe("RouteSuspenseFallback", () => {
  it("renders a polite live region with an aria-busy status role", () => {
    render(<RouteSuspenseFallback />);
    const region = screen.getByRole("status");
    expect(region).toBeInTheDocument();
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(region).toHaveAttribute("aria-live", "polite");
  });

  it("exposes a screen-reader-only Loading label", () => {
    render(<RouteSuspenseFallback />);
    const label = screen.getByText("Loading…");
    expect(label).toBeInTheDocument();
    // Visually hidden — visible UI should NOT show a "Loading…" caption;
    // the persistent shell remains the user's visual context.
    expect(label.className).toContain("sr-only");
  });

  it("does not paint a full-surface background over the persistent shell", () => {
    // Regression guard against the PR #276 design that filled the route
    // slot with a parchment-colored card and centered logo. The new
    // placeholder is intentionally transparent so the shell shows
    // through during route swaps.
    //
    // Pinned as "NO fill of ANY kind" rather than "not this one token": the
    // original assertion named a single spelling of one colour, so the same
    // regression written `bg-parchment`, `bg-white`, or an inline
    // `style={{ background }}` would have walked straight past it. jsdom
    // resolves no Tailwind, so this reads the class STRING and the inline
    // style object — neither is a painted pixel, but between them they are
    // every way this element can acquire a surface.
    render(<RouteSuspenseFallback />);
    const region = screen.getByTestId("route-suspense-fallback");

    const fills = region.className.split(/\s+/).filter((c) => /^(bg-|backdrop-)/.test(c));
    expect(fills, "the route fallback must not paint its own surface").toEqual([]);
    expect(region.getAttribute("style"), "no inline fill either").toBeNull();

    // Nor centre its content like a brand card: the bones align to the
    // route's normal body column, top-aligned, so the shell keeps its shape.
    expect(region.className).not.toContain("items-center");
    expect(region.className).not.toContain("justify-center");
    // No <img> (brand mark) inside the placeholder.
    expect(region.querySelector("img")).toBeNull();
    // No <svg> either — a centred logo is just as often inline SVG.
    expect(region.querySelector("svg")).toBeNull();
  });

  it("draws no placeholder shapes: only the sr-only label and the launch mark", () => {
    render(<RouteSuspenseFallback />);
    const region = screen.getByTestId("route-suspense-fallback");
    expect(region.querySelectorAll("[aria-hidden='true']")).toHaveLength(1);
    expect(region.innerHTML).not.toMatch(/animate-pulse|shimmer|rounded/);
    expect(region.children).toHaveLength(2);
    expect(region.children[1].hasAttribute("data-route-wait")).toBe(true);
  });
});

describe("a slow phone never sits on a blank white page (UI-01)", () => {
  /** Milliseconds until the mark starts to show, from the moment it is drawn (negative: it is there at once). */
  const delay = () => parseFloat((document.querySelector("[data-route-wait]") as HTMLElement).style.animationDelay);
  const at = (ms: number) => vi.spyOn(performance, "now").mockReturnValue(ms);
  beforeAll(() => {
    // The tests above ran on the real clock, which on a slow machine is already past 50 seconds: end their last wait at 0.
    at(0);
    render(<RouteSuspenseFallback />);
    cleanup();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.getElementById("boot-loader")?.remove();
  });

  it("a page opened from inside the app stays plain for a split-second wait, then shows the mark", () => {
    at(50_000);
    render(<RouteSuspenseFallback />);
    expect(delay()).toBe(ROUTE_WAIT_PLAIN_MS);
  });

  it("the second half of the same wait (page code, then the sign-in check) does not start over", () => {
    at(100_000);
    const first = render(<RouteSuspenseFallback />);
    at(102_000);
    first.unmount();
    at(102_100);
    const second = render(<RouteSuspenseFallback />);
    expect(delay()).toBe(ROUTE_WAIT_PLAIN_MS - 2_100);
    second.unmount();
    // Reading a page for a while ends the wait: the next one starts plain again.
    at(110_000);
    render(<RouteSuspenseFallback />);
    expect(delay()).toBe(ROUTE_WAIT_PLAIN_MS);
  });

  it("the styles pair it with the boot loader: same keyframes, and a dark H on dark", () => {
    const css = readFileSync("src/index.css", "utf8");
    const html = readFileSync("index.html", "utf8");
    for (const name of ["boot-progress-in", "boot-progress-slide"]) {
      expect(css).toMatch(new RegExp(`animation: ${name} `));
      expect(html).toContain(`@keyframes ${name}`);
    }
    expect(css).toMatch(/\[data-theme="dark"\] \.route-wait \.boot-h-mark \{ background-image: url\("\/boot-h-dark\.webp"\)/);
  });

  it("the landing page's plain ground shows the bar only, never the H (owner, 2026-09-23)", () => {
    const app = blankComments(readFileSync("src/App.tsx", "utf8"));
    expect(app).toMatch(/const LandingPlainFallback = [^\n]*<RouteWaitMark bare \/>/);
    const { container } = render(<RouteWaitMark bare />);
    expect(container.querySelector(".boot-h-mark")).toBeNull();
    expect(container.querySelector(".route-wait-bar")).not.toBeNull();
  });
});

describe("on a page load the boot loader's mark simply stays (UI-01)", () => {
  it("a fallback drawn while #boot-loader is still up counts from the page load, so there is no gap", async () => {
    vi.resetModules();
    const fresh = await import("./RouteSuspenseFallback");
    const boot = document.createElement("div");
    boot.id = "boot-loader";
    document.body.appendChild(boot);
    vi.spyOn(performance, "now").mockReturnValue(2_900);
    render(<fresh.RouteSuspenseFallback />);
    const mark = document.querySelector("[data-route-wait]") as HTMLElement;
    expect(parseFloat(mark.style.animationDelay)).toBe(ROUTE_WAIT_PLAIN_MS - 2_900);
    expect(mark.querySelector(".boot-h-mark")).not.toBeNull();
    boot.remove();
    vi.restoreAllMocks();
    cleanup();
  });
});
