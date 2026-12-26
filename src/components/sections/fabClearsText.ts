/**
 * D-051 (design audit 12-21): with the list at rest, the floating Post / Sell button sat on a card's title, town or
 * price. Hearts were already cleared (liftOverHearts); this clears the words, small icons and buttons under it too.
 * It rises to the nearest spot with none of them behind it, or to the best spot close by when the list has none.
 * Loaded on its own after the page draws (SectionCreateFab), so it adds nothing to a page's first load.
 */
export type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
/** Something the button must not sit on; `control` marks a button, icon or save heart. */
export type Block = Box & { control?: boolean };
/**
 * Farthest it rises. It was 220 for a fully clear spot, which left the button in the middle of a phone's screen, across
 * two cards (UI-02, audit 12-25); this keeps it by the bottom bar, two button heights up at most.
 */
export const MAX_TEXT_LIFT_PX = 96;
/** The button is round-ended, so this much of its left and right edge covers nothing. */
const CORNER_PX = 4;
const CONTROL_WEIGHT = 20;
/** A line's box is taller than its letters: this much of its top and bottom is empty. */
const LINE_SLACK_PX = 1;
/** Taller than this and a button is a whole card or row, not a control of its own. */
const CONTROL_MAX_PX = 56;
const HEART_GAP_PX = 8;

/** A DOMRect spreads to nothing, so its four sides are read by name. */
const toBox = ({ left, right, top, bottom }: Box): Box => ({ left, right, top, bottom });

const overlap = (pill: Box, b: Box, lift: number): number =>
  Math.max(0, Math.min(b.right, pill.right) - Math.max(b.left, pill.left)) *
  Math.max(0, Math.min(b.bottom, pill.bottom - lift) - Math.max(b.top, pill.top - lift));

/**
 * Smallest rise (px) that leaves every block clear of `pill`. A full list can have no clear spot (its gaps are shorter
 * than the button): then the nearest spot that covers the least; a control counts far more
 * than words, so the button never rests on a save heart to spare a town name. `now` is the lift it wears: with its
 * bottom spot taken, it stays where it is while that is clear, so it does not hop between two clear spots.
 */
export function liftClearOf(pill: Box, blocks: Block[], now = 0, max = MAX_TEXT_LIFT_PX): { lift: number; clear: boolean } {
  const body = { ...toBox(pill), left: pill.left + CORNER_PX, right: pill.right - CORNER_PX };
  const near = blocks.filter((b) => b.right > b.left && b.bottom > b.top && b.right > body.left && b.left < body.right);
  const covered = (lift: number) => near.reduce((sum, b) => sum + overlap(body, b, lift) * (b.control ? CONTROL_WEIGHT : 1), 0);
  const spots = [0, ...near.map((b) => Math.ceil(pill.bottom - b.top))].filter((l) => l >= 0 && l <= max).sort((x, y) => x - y);
  const clear = spots.find((l) => covered(l) === 0);
  if (clear !== undefined) return { lift: clear > 0 && now > 0 && now <= max && covered(now) === 0 ? now : clear, clear: true };
  return { lift: spots.reduce((best, l) => (covered(l) < covered(best) ? l : best), 0), clear: false };
}

/** The wide button often has no clear spot in a list of short rows. Then it goes round, which fits more gaps. */
export function restingSpot(pill: Box, blocks: Block[], now = 0): { lift: number; round: boolean } {
  const wide = liftClearOf(pill, blocks, now);
  const small = liftClearOf({ ...toBox(pill), left: Math.max(pill.left, pill.right - (pill.bottom - pill.top)) }, blocks, now);
  return wide.clear ? { lift: wide.lift, round: false } : { lift: small.lift, round: true };
}

/** What the button must not sit on: the lines of text, small icons, small buttons and save hearts drawn in `root`. */
export function blocksIn(root: Element, clearSelector: string): Block[] {
  const out: Block[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const host = n.parentElement;
    if (!host || !n.nodeValue?.trim()) continue;
    const clip = host.getBoundingClientRect();
    // Screen-reader-only text is clipped to a pixel; text on a screen far below is not behind the button.
    if (clip.width <= 1 || clip.bottom < 0 || clip.top > window.innerHeight) continue;
    range.selectNodeContents(n);
    for (const r of Array.from(range.getClientRects())) {
      out.push({ left: Math.max(r.left, clip.left), right: Math.min(r.right, clip.right), top: r.top + LINE_SLACK_PX, bottom: r.bottom - LINE_SLACK_PX });
    }
  }
  root.querySelectorAll("svg, button, a").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.height <= CONTROL_MAX_PX) out.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, control: true });
  });
  root.querySelectorAll(clearSelector).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0) out.push({ left: r.left, right: r.right, top: r.top - HEART_GAP_PX, bottom: r.bottom + HEART_GAP_PX, control: true });
  });
  return out;
}

/** Look again when the list or the room it has changes (a banner opens above it, more rows arrive). Returns the stop. */
export function watchSize(root: Element, look: () => void): () => void {
  if (typeof ResizeObserver === "undefined") return () => undefined;
  const seen = new ResizeObserver(() => look());
  [root, ...Array.from(root.children)].forEach((el) => seen.observe(el));
  return () => seen.disconnect();
}
