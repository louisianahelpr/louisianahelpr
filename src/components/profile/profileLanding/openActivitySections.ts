import { useSectionPrefs } from "@/components/sections/useSectionPrefs";
import { useSectionTabs } from "@/components/mobileNav/useSectionTabs";

/**
 * The sections Your activity draws tiles for (board 18): the member's visible sections, in their Customize order,
 * that are open to them and listed here (owner 2026-11-17: Shops and Homes stay unlisted until they launch).
 * One rule for the landing (YourActivity) and its loading frame (ProfilePageSkeleton, FTU-0601), so the skeleton
 * draws as many tile rows as the page will.
 */
export function useOpenActivitySections() {
  const { visible } = useSectionPrefs();
  const live = useSectionTabs();
  const isOn = (s: (typeof visible)[number]) => s.feature === null || !!live.find((t) => t.path === s.path)?.on;
  const isListedHere = (s: (typeof visible)[number]) => live.find((t) => t.path === s.path)?.listed !== false;
  const open = visible.filter((s) => isOn(s) && isListedHere(s));
  // M8/M9 (owner 11-16): a section closed to the viewer is not listed, so the "opening soon" line never names it.
  const closed = visible.filter((s) => !isOn(s) && isListedHere(s));
  return { open, closed };
}

/** Every section has two Your activity tiles (ACTIVITY_TILES: both sides of the section). */
export const TILES_PER_SECTION = 2;
