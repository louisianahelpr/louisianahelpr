/**
 * FTUD-140 (Declutter first-time-user audit 12-11): the full-screen photo viewer turns to the next photo on a sideways
 * swipe, like every phone photo app; a short or mostly-vertical drag does nothing.
 * @mutate src/components/dashboard/PhotoLightbox.tsx |         const step = dx < 0 ? 1 : -1; |         const step = 0;
 * @mutate src/components/dashboard/PhotoLightbox.tsx |       if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) { |       if (Math.abs(dx) >= 0) {
 */
import { describe, expect, it, afterEach } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { PhotoLightbox } from "@/components/dashboard/PhotoLightbox";

const PHOTOS = ["https://x.test/a.jpg", "https://x.test/b.jpg", "https://x.test/c.jpg"];

function Harness({ start = 0 }: { start?: number }) {
  const [i, setI] = useState<number | null>(start);
  return (
    <>
      <output data-testid="at">{String(i)}</output>
      <PhotoLightbox photos={PHOTOS} lightboxIndex={i} setLightboxIndex={setI} />
    </>
  );
}

// jsdom's TouchEvent drops plain-object touch lists, so the lists ride on a plain bubbling event (React reads them).
const touch = (el: Element, type: string, touches: { clientX: number; clientY: number }[], changed = touches) => {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "touches", { value: touches });
  Object.defineProperty(ev, "changedTouches", { value: changed });
  act(() => { el.dispatchEvent(ev); });
};
const swipe = (el: Element, from: [number, number], to: [number, number]) => {
  touch(el, "touchstart", [{ clientX: from[0], clientY: from[1] }]);
  touch(el, "touchend", [], [{ clientX: to[0], clientY: to[1] }]);
};

describe("FTUD-140: swipe in the photo viewer", () => {
  afterEach(cleanup);
  // The big photo on screen (its alt names its place; the thumbnails' alt is empty).
  const img = () => screen.getByAltText(`Photo ${Number(screen.getByTestId("at").textContent) + 1}`);

  it("a swipe left shows the next photo, a swipe right the previous one", () => {
    render(<Harness start={1} />);
    expect(screen.getByTestId("at").textContent).toBe("1");
    swipe(img(), [300, 400], [150, 410]);
    expect(screen.getByTestId("at").textContent).toBe("2");
    swipe(img(), [100, 400], [260, 395]);
    expect(screen.getByTestId("at").textContent).toBe("1");
  });

  it("a short or mostly-vertical drag stays on the photo, and the ends do not wrap", () => {
    render(<Harness start={0} />);
    swipe(img(), [300, 400], [280, 400]);
    swipe(img(), [300, 400], [240, 600]);
    expect(screen.getByTestId("at").textContent).toBe("0");
    swipe(img(), [100, 400], [300, 400]);
    expect(screen.getByTestId("at").textContent).toBe("0");
  });
});
