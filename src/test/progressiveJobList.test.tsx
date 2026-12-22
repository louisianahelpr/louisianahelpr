/**
 * Q178 (12-22): the Jobs feed draws plain rows first and fetches the virtualizer (~7.5 KB gz) only for a long list.
 * A short list never asks for it, a long one hands over while the feed is at the top, and a reader who has scrolled
 * keeps the rows they are looking at. Every job is always reachable.
 *
 * @mutate src/components/dashboard/ProgressiveJobList.tsx |     if (long) virtualList.start(); |     virtualList.start();
 * @mutate src/components/dashboard/ProgressiveJobList.tsx | (scrollEl?.scrollTop ?? 0) > 0 \|\| | 
 * @mutate src/components/dashboard/ProgressiveJobList.tsx | setWanted(shown + STEP) | setWanted(shown)
 * @mutate src/components/dashboard/MainFeedSection.tsx | import { ProgressiveJobList } from "@/components/dashboard/ProgressiveJobList"; | import { VirtualizedJobList as ProgressiveJobList } from "@/components/dashboard/VirtualizedJobList";
 */
import { readFileSync } from "node:fs";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loads = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/components/dashboard/VirtualizedJobList", () => {
  loads.n += 1;
  return { VirtualizedJobList: () => <div data-testid="virtual" /> };
});

const jobs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `j${i}` }));
const rows = () => document.querySelectorAll("[data-index]").length;
let see: (() => void) | null = null;

/** A fresh module each time: the loaded virtualizer is kept for the page's life. */
async function feed(n: number, scrollTop = 0) {
  vi.resetModules();
  const { ProgressiveJobList } = await import("@/components/dashboard/ProgressiveJobList");
  const el = document.createElement("div");
  Object.defineProperty(el, "scrollTop", { value: scrollTop, writable: true });
  render(<ProgressiveJobList items={jobs(n)} scrollElementRef={{ current: el }} getKey={(j) => j.id} renderItem={(j) => <p>{j.id}</p>} />);
  return el;
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });

beforeEach(() => {
  loads.n = 0;
  see = null;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (e: { isIntersecting: boolean }[]) => void) { see = () => cb([{ isIntersecting: true }]); }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("the Jobs feed's plain rows, then the virtualizer (Q178)", () => {
  it("MainFeedSection does not import the virtualizer itself", () => {
    expect(readFileSync("src/components/dashboard/MainFeedSection.tsx", "utf8")).not.toMatch(/from "@\/components\/dashboard\/VirtualizedJobList"/);
  });

  it("a list of 30 draws every row and never fetches the virtualizer", async () => {
    await feed(30);
    await settle();
    expect(rows()).toBe(30);
    expect(loads.n).toBe(0);
  });

  it("a longer list draws its first 30 at once, then hands over at the top", async () => {
    await feed(75);
    expect(rows()).toBe(30);
    expect(await screen.findByTestId("virtual")).toBeTruthy();
  });

  it("scrolled down, the rows stay put and more are added until every job is there; back at the top it hands over", async () => {
    const el = await feed(75, 400);
    await settle();
    expect(screen.queryByTestId("virtual")).toBeNull();
    expect(rows()).toBe(30);
    act(() => see?.());
    expect(rows()).toBe(60);
    act(() => see?.());
    expect(rows()).toBe(75);
    el.scrollTop = 0;
    act(() => { el.dispatchEvent(new Event("scroll")); });
    await waitFor(() => expect(screen.getByTestId("virtual")).toBeTruthy());
  });

  it("without IntersectionObserver every job is drawn", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    await feed(75, 400);
    expect(rows()).toBe(75);
  });
});
