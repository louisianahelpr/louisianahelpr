/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-097: with a later status chip lit, the row scrolled so "All" sat
 * at the left edge as a hard-edged sliver; only the right edge faded. The shared StatusBoxes (Shop tab, Jobs, Declutter)
 * now fades its left edge too once the row is off its start, as SectionTabs does. Red before: the @mutate below.
 *
 * @mutate src/components/sections/StatusBoxes.tsx |       readOffStart();\n    }; |     };
 */
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { StatusBoxes } from "@/components/sections/StatusBoxes";

type K = "answer" | "make" | "earlier";
const BOXES = [
  { key: "answer" as const, label: "Needs you", count: 0 },
  { key: "make" as const, label: "To make", count: 0 },
  { key: "earlier" as const, label: "Done", count: 0 },
];

describe("SHO-097: a scrolled status row fades both edges", () => {
  it("at its start only the right edge fades; scrolled to a lit later chip, the left edge fades too", () => {
    const onToggle = () => {};
    const { container, rerender } = render(<StatusBoxes<K> boxes={BOXES} value={null} onToggle={onToggle} fade />);
    const track = container.querySelector<HTMLElement>("[role='group']")!;
    expect(track.className).toMatch(/\[mask-image:linear-gradient\(to_right,#000_calc\(100%-40px\),transparent\)\]/);
    let scrollLeft = 0;
    Object.defineProperty(track, "scrollWidth", { configurable: true, get: () => 420 });
    Object.defineProperty(track, "clientWidth", { configurable: true, get: () => 351 });
    Object.defineProperty(track, "scrollLeft", { configurable: true, get: () => scrollLeft, set: (v: number) => { scrollLeft = v; } });
    track.getBoundingClientRect = () => ({ left: 12, right: 363 }) as DOMRect;
    const done = track.querySelector<HTMLElement>("[data-status-box='earlier']")!;
    done.getBoundingClientRect = () => ({ left: 300 - scrollLeft, right: 370 - scrollLeft }) as DOMRect;
    rerender(<StatusBoxes<K> boxes={BOXES} value="earlier" onToggle={onToggle} fade />);
    expect(scrollLeft).toBeGreaterThan(0);
    expect(track.className).toMatch(/\[mask-image:linear-gradient\(to_right,transparent,#000_24px,#000_calc\(100%-40px\),transparent\)\]/);
  });
});
