import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Where a popup's corner controls (the X, and a dialog's `topRightSlot`) hang, so they STAY PUT while a tall popup
 * scrolls. DialogContent and a bottom SheetContent are their own scrollers (`overflow-y-auto`), and an `absolute` child
 * of a scroller scrolls away with its content: the X left the screen on every popup taller than the phone.
 *
 * A zero-size sticky point, HOLD px in from the card's top and right edges wherever the card is scrolled to, and a
 * frame drawn back out from it to the card's own corner. Offsets inside the frame therefore still count from the card's
 * padding box, exactly as they did when the X was a direct child. HOLD must be past every card's top padding and inside
 * its shortest content (a 16px pad and a 44px title row), because a sticky box never leaves its container's content box.
 *
 * It takes no room: it is the last thing in a sheet's block flow, and in a dialog's grid it sits in row 1 of a
 * zero-width second column (DialogContent keeps its other children, and those of a `contents` wrapper, in the first),
 * so no row gap is added. It stays LAST in the DOM, so the tab order and Radix's initial focus are what they were.
 * Guarded by src/test/popupCornerStaysPut.test.tsx.
 */
const HOLD = 48;

interface Pad { top: number; right: number }
const pointStyle = (pad: Pad, lift: number): React.CSSProperties => ({
  position: "sticky", top: HOLD - pad.top, bottom: `calc(100% - ${HOLD - pad.top}px)`, zIndex: 10, width: 0, height: 0,
  // Laid out HOLD px in from the right edge, not held there: held, its unheld place would add sideways scroll.
  // Always set, or a card's own `space-y-*` would add its gap below the last row. The two cancel: `lift` moves only the
  // place the point is laid out in, so controls that hang below it do not add scroll under a sheet with no bottom pad.
  marginTop: -lift, marginBottom: lift,
  marginLeft: `calc(100% - ${HOLD - pad.right}px)`, marginRight: HOLD - pad.right, gridColumn: 2, gridRow: 1, background: "inherit",
});
// 280px wide so the icon cluster keeps its natural width; no height, so it catches no taps of its own.
const FRAME_STYLE: React.CSSProperties = {
  position: "absolute", top: -HOLD, right: -HOLD, width: 280, height: 0, background: "inherit",
};

/**
 * `on={false}` renders the children bare: a popup with no corner control, or one whose card does not itself scroll.
 * `lift`: how far the controls reach below HOLD, for a card that lays the point out last in block flow.
 */
export const PopupCorner = ({ on, cover, lift = 0, children }: { on: boolean; cover: string; lift?: number; children: React.ReactNode }) => {
  const point = React.useRef<HTMLDivElement>(null);
  const [pad, setPad] = React.useState<Pad>({ top: 0, right: 0 });
  // A browser counts sticky offsets from inside the scroller's padding, and callers set that padding (`p-0`, `pt-11`,
  // `sm:p-5`), so it is read from the card: before the first paint, and again when the card is resized.
  React.useLayoutEffect(() => {
    const card = point.current?.parentElement;
    if (!card) return;
    const read = () => {
      const css = getComputedStyle(card);
      const top = Math.min(parseFloat(css.paddingTop) || 0, HOLD);
      const right = Math.min(parseFloat(css.paddingRight) || 0, HOLD);
      setPad((was) => (was.top === top && was.right === right ? was : { top, right }));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(read);
    watch.observe(card);
    return () => watch.disconnect();
  }, [on]);
  React.useEffect(() => {
    const scroller = point.current?.parentElement;
    if (!scroller) return;
    const mark = () => { point.current?.toggleAttribute("data-scrolled", scroller.scrollTop > 0); };
    mark();
    scroller.addEventListener("scroll", mark, { passive: true });
    return () => scroller.removeEventListener("scroll", mark);
  }, [on]);
  if (!on) return <>{children}</>;
  return (
    <div ref={point} data-popup-corner="" data-frame-chrome="true" className="group/corner" style={pointStyle(pad, lift)}>
      {/* The slot row passes the card's ground on to its own cover, and like the cover only once scrolled. */}
      <div style={FRAME_STYLE} className="group-data-[scrolled]/corner:[&>[data-corner-row]]:[background:inherit]">
        <PopupCornerCover className={cn("right-0 top-0", cover)} />
        {children}
      </div>
    </div>
  );
};

/**
 * The card's own ground (colour and gradient: `bg-premium-page` has both) behind the corner controls, so scrolled text
 * cannot be read through a bare X. Drawn only once the popup has scrolled: at rest nothing is under the X, and a photo
 * or tint up there is left alone.
 */
export const PopupCornerCover = ({ className }: { className: string }) => (
  <div aria-hidden="true" data-corner-cover="" style={{ background: "inherit" }}
    className={cn("absolute -z-10 invisible group-data-[scrolled]/corner:visible", className)} />
);
