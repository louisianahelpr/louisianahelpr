/**
 * DBR-01 (audit 12-27): Back from an item put every shopper at the top of Declutter Browse, because ScrollToTop kept and
 * restored only AppShell's scroller and the window, never the [data-app-page-scroll] column SectionScreen and AppPage
 * scroll, and tried once, before the list was drawn. In a browser on 12-28: 6,067 px before and after at 375, 3,024 at 1440.
 *
 * @mutate src/lib/scrollRestore.ts | const PAGE_SCROLLERS = ".app-shell-scroll, [data-app-page-scroll]"; | const PAGE_SCROLLERS = ".app-shell-scroll";
 * @mutate src/lib/scrollRestore.ts |     frame = requestAnimationFrame(place); |     return stop();
 * @mutate src/lib/scrollRestore.ts |   for (const e of READER) window.addEventListener(e, stop, { capture: true, passive: true }); |
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import ScrollToTop from "@/components/ScrollToTop";

/** A page column `height` tall in a 500px frame, as SectionScreen draws it (jsdom lays nothing out). */
let height = 5000;
function Column({ name }: { name: string }) {
  return (
    <div data-app-page-scroll="" data-name={name} ref={(el) => {
      if (!el) return;
      Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => height });
      Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 500 });
      let top = 0;
      Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = Math.max(0, Math.min(v, height - 500)); } });
    }} />
  );
}
const column = () => document.querySelector<HTMLElement>("[data-app-page-scroll]")!;
const frames = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function leaveListAt(top: number) {
  height = 5000;
  const router = createMemoryRouter([{ path: "/", element: <><ScrollToTop /><Outlet /></>, children: [{ path: "list", element: <Column key="list" name="list" /> }, { path: "item", element: <p>item</p> }] }], { initialEntries: ["/list"] });
  render(<RouterProvider router={router} />);
  column().scrollTop = top;
  column().dispatchEvent(new Event("scroll"));
  await act(async () => { await router.navigate("/item"); });
  return router;
}
afterEach(cleanup);

describe("Back returns to the same place in the list", () => {
  it("waits for the list to be drawn again, then puts it back", async () => {
    const router = await leaveListAt(2300);
    height = 600; // the placeholders: too short to scroll there
    await act(async () => { await router.navigate(-1); });
    await frames(60);
    expect(column().scrollTop).toBe(100);
    column().dispatchEvent(new Event("scroll")); // the short page's own offset is never kept
    height = 5000;
    await frames(80);
    expect(column().scrollTop).toBe(2300);
  });

  it("stops as soon as the reader touches the page", async () => {
    const router = await leaveListAt(2300);
    height = 600;
    await act(async () => { await router.navigate(-1); });
    await frames(40);
    window.dispatchEvent(new Event("touchstart"));
    height = 5000;
    await frames(80);
    expect(column().scrollTop).toBe(100);
  });
});
