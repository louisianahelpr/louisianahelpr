/**
 * A section's "My …" menu (owner 11-08, the Vinted header): the section's own lists (Declutter: Buying, Selling,
 * Deliver, Wanted, Free) and its settings left the top of the screen for one sheet opened from the profile photo.
 * Each row keeps its to-do count; the photo wears a dot while any row has one.
 */
interface SectionMineItem {
  key: string;
  label: string;
  to: string;
  /** A to-do count, drawn as the alert badge. */
  count?: number;
  /** A plain number (Selling: how many items are for sale), drawn quietly. */
  quiet?: number;
  /** FTU-0174: one short line under the label saying what the list holds. */
  caption?: string;
}

export interface SectionMineMenu {
  /** "My Declutter". */
  title: string;
  items: SectionMineItem[];
  /** The section's settings (the gear that used to end the tabs row). */
  settings?: { label: string; to: string };
}

/** How many to-dos the menu holds: the photo's dot shows while this is above 0. */
export function mineToDoCount(menu: SectionMineMenu | undefined): number {
  return menu ? menu.items.reduce((n, i) => n + (i.count && i.count > 0 ? i.count : 0), 0) : 0;
}

/**
 * Polish audit 11-27 #117: the sections whose phone dock tab already wears this same to-do count (needsYouStore, capped
 * at 99+ by formatUnreadBadge): on these the photo draws no second marker (the inbox "99+", a dot on the photo and the
 * Jobs tab's count all sat in one header). Homes has no counted dock tab, so its photo keeps the dot. Must match the
 * dock items that carry a badgeKey (phoneDockItems). Guard: src/test/declutterHeaderVinted.test.tsx.
 */
export const DOCK_COUNTED_SECTIONS: ReadonlySet<string> = new Set(["jobs", "declutter", "shops"]);
