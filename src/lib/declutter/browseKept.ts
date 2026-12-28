/**
 * What Browse drew above its grid, by history entry, so Back finds the same page (DBR-01, audit 12-27). Coming back,
 * "Because you looked at" appeared above the cards for the item just opened, and pushed the one they left from down.
 * Guard: src/test/declutterBrowseWalk1227.test.tsx.
 */
export interface BrowseKept {
  /** The first answer's cards were drawn, so this visit has no rows above the grid (DEC-008). */
  hadPreview: boolean;
  /** The looked-at categories this visit's row was picked from. */
  looked: Record<string, number>;
}

const keptByEntry = new Map<string, BrowseKept>();

export const readBrowseKept = (entry: string): BrowseKept | undefined => keptByEntry.get(entry);
export const keepBrowse = (entry: string, kept: BrowseKept): void => void keptByEntry.set(entry, kept);
