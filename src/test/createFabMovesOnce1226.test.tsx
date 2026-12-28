/**
 * UI-02 (audit 12-25): the floating "Post a job" / "Sell" button jumped up and down by itself. Every look put it back at
 * its bottom spot (to clear the save hearts) and lifted it again 120 ms later (to clear the words), so on Posted its top
 * read 652, 448, 652, 448, 652, 488, 652, 488 in 3.5 s with nothing touched, and it hopped again after every scroll: a
 * tap could miss it. It now works out both in one step and moves only when the answer changed.
 *
 * @mutate src/components/sections/SectionCreateFab.tsx |       if (next === lifted) return;\n      lifted = next;\n      setLift(next); |       setLift(0); lifted = 0; setTimeout(() => { lifted = next; setLift(next); }, 120);
 * @mutate src/components/sections/SectionCreateFab.tsx | const FIRST_ROWS_MS = 1000; | const FIRST_ROWS_MS = 0;
 *
 * Hidden and shown again (Declutter's map, an empty search, bulk actions) it starts over: the lift or the hidden state it
 * had before belonged to another list.
 * @mutate src/components/sections/SectionCreateFab.tsx |       setLift(0);\n      setFolded(false); |       setFolded(false);
 * @mutate src/components/sections/SectionCreateFab.tsx |       setLift(0);\n      setFolded(false); |       setLift(0);
 *
 * HSU-04 (audit 12-27): a message over the button is not the list under it.
 * @mutate src/components/sections/SectionCreateFab.tsx |  && !e.closest(NOT_THE_PAGE)); | );
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticLight: () => {} }));

import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";

type B = { left: number; right: number; top: number; bottom: number };
const rect = (b: B) => ({ ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top, toJSON: () => b }) as DOMRect;
const REST = { left: 200, right: 359, top: 652, bottom: 700 };
/** A save heart under the button, and a "See details" button above it: the hearts alone say 48 up, both say 78. */
const HEART = { left: 300, right: 344, top: 668, bottom: 712 };
let details: B;
const up = (el: Element) => parseFloat((el as HTMLElement).style.marginBottom || "0");

beforeEach(() => {
  vi.useFakeTimers();
  details = { left: 210, right: 290, top: 630, bottom: 650 };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.hasAttribute("data-card-heart")) return rect(HEART);
    if (this.hasAttribute("data-details")) return rect(details);
    if (this.getAttribute("data-testid") === "section-create-fab") return rect({ ...REST, top: REST.top - up(this), bottom: REST.bottom - up(this) });
    return rect({ left: 0, right: 0, top: 0, bottom: 0 });
  });
  // jsdom lays out no text; the two buttons above are what the button must keep clear of.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  // jsdom has no hit test: the list is what sits under the button.
  document.elementsFromPoint = () => Array.from(document.querySelectorAll("[data-testid='panel'] > div"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (document as unknown as { elementsFromPoint?: unknown }).elementsFromPoint;
});

/** Draws a scrolling list with the button over it and records every bottom margin the button is ever given. */
async function open() {
  /** `hide`: something on the screen has its own create button. `bare`: the list has nothing under the button. */
  const screenOf = ({ hide = false, bare = false } = {}) => (
    <MemoryRouter>
      <div data-testid="panel" style={{ overflowY: "auto" }}>
        <div>{!bare && <><button data-card-heart="" aria-label="Save Yoga mat" /><button data-details="">See details</button></>}</div>
      </div>
      <HideSectionCreateFab active={hide} />
      <SectionCreateFab section="jobs" text="Post a job" />
    </MemoryRouter>
  );
  const { container, rerender } = render(screenOf());
  const show = (how: { hide?: boolean; bare?: boolean }) => act(() => { rerender(screenOf(how)); });
  const panel = container.querySelector("[data-testid='panel']") as HTMLElement;
  Object.defineProperty(panel, "scrollHeight", { configurable: true, get: () => 4000 });
  Object.defineProperty(panel, "clientHeight", { configurable: true, get: () => 700 });
  const fab = screen.getByTestId("section-create-fab");
  const spots: number[] = [up(fab)];
  const seen = new MutationObserver(() => { if (up(fab) !== spots[spots.length - 1]) spots.push(up(fab)); });
  seen.observe(fab, { attributes: true, attributeFilter: ["style"] });
  const wait = async (ms: number) => {
    for (let left = ms; left > 0; left -= 20) await act(async () => { await vi.advanceTimersByTimeAsync(20); });
  };
  await act(async () => { await vi.dynamicImportSettled(); });
  return { panel, spots, wait, show };
}

describe("the floating create button moves once, and only when it has to (UI-02)", () => {
  it("while the page opens it goes straight to its resting spot and stays there", async () => {
    const { spots, wait } = await open();
    await wait(4000); // every look it takes on its own: 0, 400, 1200 and 2500 ms
    expect(spots).toHaveLength(2);
    expect(spots[1]).toBeGreaterThan(0);
    expect(spots[1]).toBeLessThanOrEqual(96);
  });

  it("rows that land in the page's first second do not move it one by one", async () => {
    const { spots, wait } = await open();
    await wait(450); // the look at 400 ms sees the first rows
    details = { left: 210, right: 290, top: 575, bottom: 600 }; // right where the first answer would have put it
    await wait(3500);
    expect(spots).toHaveLength(2);
  });

  it("a screen that changes size without moving anything under it leaves the button still", async () => {
    const { spots, wait } = await open();
    await wait(4000);
    const before = spots.length;
    act(() => { window.dispatchEvent(new Event("resize")); });
    await wait(1000);
    expect(spots.length).toBe(before);
  });

  it("a small scroll that leaves the same things under it does not move it", async () => {
    const { panel, spots, wait } = await open();
    await wait(4000);
    const before = spots.length;
    act(() => { panel.scrollTop = 300; fireEvent.scroll(panel); });
    act(() => { panel.scrollTop = 250; fireEvent.scroll(panel); });
    await wait(1000);
    expect(spots.length).toBe(before);
  });

  it("HSU-04: a message that comes and goes over the button while the page loads does not move it", async () => {
    const { spots, wait } = await open();
    const page = document.elementsFromPoint;
    const message = document.createElement("ol");
    message.setAttribute("data-sonner-toaster", "");
    message.innerHTML = "<li data-sonner-toast><div>That didn't save</div></li>";
    document.body.appendChild(message);
    try {
      await wait(1100);
      for (let i = 0; i < 8; i++) {
        document.elementsFromPoint = i % 2 ? page : () => [message.querySelector("div")!, ...page.call(document, 0, 0)];
        act(() => { window.dispatchEvent(new Event("resize")); });
        await wait(250);
      }
      expect(spots).toHaveLength(2);
    } finally {
      message.remove();
    }
  });

  it("hidden and shown again with nothing under it, it is back at its bottom spot", async () => {
    const { wait, show } = await open();
    await wait(4000);
    expect(up(screen.getByTestId("section-create-fab"))).toBeGreaterThan(0);
    show({ hide: true });
    expect(screen.queryByTestId("section-create-fab")).toBeNull();
    show({ bare: true });
    await wait(4000);
    expect(up(screen.getByTestId("section-create-fab"))).toBe(0);
  });

  it("hidden by a scroll down, then replaced and shown again, it can be seen and tapped", async () => {
    const { panel, wait, show } = await open();
    act(() => { panel.scrollTop = 300; fireEvent.scroll(panel); });
    expect(screen.getByTestId("section-create-fab").hasAttribute("data-away")).toBe(true);
    show({ hide: true });
    show({ bare: true });
    await wait(4000);
    expect(screen.getByTestId("section-create-fab").hasAttribute("data-away")).toBe(false);
  });
});
