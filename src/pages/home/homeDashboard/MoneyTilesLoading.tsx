/**
 * The head of You › Money while its tile's reads are out (HomeMoneyTiles, placement "money"): one tile's frame.
 * EarningsPageSkeleton draws it too, so the page's first frame (the tab's chunk still loading) already has it.
 * Q2708 (11-06): it used to appear above the wallet bones only once EarningsTab ran (lab shift at ~1.3 s).
 * Its own file, with no imports, so the skeleton does not pull HomeMoneyTiles' graph onto its chunk.
 *
 * SPQ-26 (audit 2026-12-28): the frame was an empty white box of one height, and the card that fills it has up to four
 * more lines, so Earned / Spent dropped 117 px under a finger when the amounts came. What the card holds is the
 * member's own, so its last height on this device is kept (a number of pixels, nothing about the money) and held here,
 * with grey lines so it reads as loading. A first visit has no height to hold, so there EarningsTab draws Earned / Spent
 * as a grey bar until the amounts are in (moneyTileHeightKnown): it still moves once, but nothing that takes a tap does.
 */
const HEIGHT_KEY = "helpr_money_tile_h";

export function MoneyTilesLoading() {
  const held = lastMoneyTileHeight();
  return (
    <div data-home-money="money" data-money-loading="" aria-hidden="true" className="grid grid-cols-2 gap-3">
      <div className="liquid-glass p-card lg:p-4 flex flex-col items-start gap-0.5 col-span-2 animate-pulse" style={held ? { minHeight: held } : undefined}>
        {/* The words only size the grey lines. `invisible`, not a transparent colour: Windows high contrast paints every
            colour itself, and showed "$0,000.00". */}
        <span className="text-ds-13 rounded bg-muted"><span className="invisible">Heading to your bank</span></span>
        <span className="text-ds-24 font-bold leading-tight rounded bg-muted"><span className="invisible">$0,000.00</span></span>
        <span className="text-ds-13 leading-snug rounded bg-muted"><span className="invisible">Approved, not sent yet</span></span>
      </div>
    </div>
  );
}

/** Taller than any real card is a damaged value, not a height to hold. */
const MOST_PX = 420;

function lastMoneyTileHeight(): number | null {
  try {
    const px = Number(localStorage.getItem(HEIGHT_KEY));
    return px > 0 && px <= MOST_PX ? px : null;
  } catch {
    return null; // storage blocked: the plain tile's height
  }
}

/** Whether this device has a height to hold; without one the card grows when the amounts come. */
export const moneyTileHeightKnown = (): boolean => lastMoneyTileHeight() !== null;

/** The filled card, measured once it is drawn. */
export function keepMoneyTileHeight(tiles: HTMLElement | null): void {
  const px = Math.round(tiles?.offsetHeight ?? 0);
  if (px <= 0) return;
  try {
    localStorage.setItem(HEIGHT_KEY, String(px));
  } catch {
    /* storage blocked: the next visit holds the plain tile */
  }
}
