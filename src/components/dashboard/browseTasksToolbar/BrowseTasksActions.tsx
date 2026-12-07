import type { Ref } from "react";
import { Bookmark, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchTriggerSlot } from "@/components/ui/ScreenHeaderRow";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * V-100 (fix queue 1203): at desktop web width Search, Filters and Map also say what they are, like the gear (V-034)
 * and Help in the top bar. useIsWebDesktop, not an lg: class, so the native WebView on a wide iPad keeps bare icons.
 * Search's width is FIXED so the slot held open while search is open (SearchTriggerSlot) matches it exactly.
 */
const WORDED_ICON_CLASS = "!w-auto gap-1.5 px-3";
const SEARCH_WORDED_WIDTH = "104px";
const WORD_CLASS = "text-ds-14 font-semibold";

/**
 * App audit 11-23 H3 (owner 11-21, "no circles on header icons"): an on Search or Filters icon (search open or typed,
 * the sheet open or a filter set) wore a tinted disc with a ring. The on state is the olive icon colour alone, as
 * Declutter's plain Filters icon (FiltersIconButton plain); only the hover tint stays.
 * Guard: src/test/headerIconsNoCircle.test.ts.
 */
const HEADER_ICON_ON = "ctl-tint text-[hsl(var(--bark))]";
const HEADER_ICON_OFF = "ctl-tint text-muted-foreground hover:text-foreground";

export interface BrowseTasksActionsProps {
  /** Show ONLY saved jobs. Owner: "how can they see saved jobs? add a button
   *  by search" — saving a job had no destination at all before this, so the
   *  bookmark on every card wrote to a list nobody could open. Optional: the
   *  guest feed has no saved jobs and passes neither. */
  savedOnly?: boolean;
  onToggleSavedOnly?: () => void;
  /** How many are saved — shown on the button so an empty list is visible
   *  BEFORE the tap rather than after it. */
  savedCount?: number;
  /** Dashboard filter state + setters (from useDashboardFilters). */
  filters: ReturnType<typeof useDashboardFilters>;
  /**
   * Forwarded to the Filters button so the desktop-web filter popover can
   * anchor to it. The panel is rendered by BrowseTasksToolbar, a different
   * component, so the two are joined by this ref rather than by a shared
   * <Popover> subtree. Omit it and nothing changes — the sheet still opens.
   */
  filtersButtonRef?: Ref<HTMLButtonElement>;
}

/**
 * The Browse feed's icon cluster — search · filters. Two buttons, the same two
 * My Posts / My Jobs carry, in the same trailing slot of the same
 * <ScreenHeaderRow>.
 *
 * It used to be four. The List⇄Map toggle and Saved searches moved INTO the
 * filter sheet (owner: "move saved filters and map view into the filter option
 * and move the rest up into the 1 column so it's the same size layout as jobs
 * and post") — see the "View" and "Saved searches" sections built in
 * BrowseTasksToolbar. Neither was dropped; both are one tap further in, and
 * labelled with words now instead of a bare glyph.
 *
 * Returns a bare fragment of buttons rather than a wrapper, so the header
 * row's own `gap-1` cluster owns the spacing.
 *
 * Both controls mutate `filters`, owned by the page (useDashboardFilters).
 * `searchOpen` and `filtersOpen` live in that shared state, so these buttons
 * drive the input and the sheet that BrowseTasksToolbar renders around them —
 * there is only ever one copy of each piece.
 */
/**
 * Saved moved into the filter sheet on EVERY surface (owner) — it is a filter,
 * and it was the last control that was an icon here but a row there.
 *
 * Kept as a named flag rather than deleting the branch: the button, its count
 * badge and its pressed styling are one edit from returning if the decision
 * reverses, and a bare `false &&` is a lint error (constant condition) as well
 * as being unreadable at the call site.
 */
const SAVED_IN_TOOLBAR = false as boolean;

export function BrowseTasksActions({
  filters,
  filtersButtonRef,
  savedOnly = false,
  onToggleSavedOnly,
  savedCount = 0,
}: BrowseTasksActionsProps) {
  const worded = useIsWebDesktop();
  return (
    <>
      {/* Saved moved into the filter sheet on EVERY surface (owner) — it is a
          filter, and it was the last control that was an icon here but a row
          there. `false &&` rather than deletion: the button, its badge and its
          pressed styling are one edit away if it ever comes back to the row. */}
      {SAVED_IN_TOOLBAR && onToggleSavedOnly && (
        <Button
          variant="ghost"
          size="iconCompact"
          onClick={onToggleSavedOnly}
          aria-pressed={savedOnly}
          aria-label={
            savedOnly
              ? "Show all jobs"
              : `Show saved jobs${savedCount ? ` (${savedCount})` : ""}`
          }
          className={`btn-press relative focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))] ${
            savedOnly ? HEADER_ICON_ON : HEADER_ICON_OFF
          }`}
        >
          <Bookmark
            className="w-5 h-5"
            fill={savedOnly ? "currentColor" : "none"}
          />
          {savedCount > 0 && !savedOnly && (
            <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-primary text-primary-foreground text-ds-9 font-bold flex items-center justify-center">
              {savedCount > 9 ? "9+" : savedCount}
            </span>
          )}
        </Button>
      )}
      {/* SEARCH IS AN ICON ON EVERY SURFACE, PHONE INCLUDED.
          It used to be hidden behind a `compact` flag on phone and native,
          which left the Browse brand row as emblem + filter + bell with a
          MEASURED 158px hole in the middle of it (375px, Chrome, seeded
          account: emblem ends x78, the first icon starts x236) and put the
          only route to search two taps deep inside the Filters sheet — a
          drawer nobody opens looking for a search box. My Posts and My Jobs
          both carry a "Search jobs" icon in the same slot on the same phone
          width, so Browse was also the odd screen out.
          The width argument the flag rested on was measured when this cluster
          was FIVE controls (search, saved, view, filters + the live pill).
          Saved, View and Saved-searches have all since moved into the sheet,
          so the row is now emblem + search + filter + bell: 156px of controls
          against 201px of room at 320, and 158px of slack at 375 — the hole
          this fills. */}
      {/* THE MAGNIFIER MOVES INTO THE FIELD (owner, 2026-09-19: "the magnifier
          should move to the left and the x stay"). While search is open it is
          not a button in this cluster at all — BrowseSearchBar renders the
          glyph inside the field's left edge, and the ✕ on the right is the
          only control in it.
          Its 40px slot is held OPEN in its place, by whichever row is
          rendering this cluster. That is not spare decoration: the ✕ is
          anchored to the field's trailing edge, so without the slot the field
          grows 44px further right and the ✕ lands squarely on the box this
          button comes back to — close, re-open, close, the owner's three
          clicks. See SearchTriggerSlot in ScreenHeaderRow for the arithmetic.
          The phone brand row (DashboardTitleBar) unmounts this whole cluster
          instead, so nothing of it is near the ✕ there. */}
      {filters.searchOpen ? (
        <SearchTriggerSlot width={worded ? SEARCH_WORDED_WIDTH : "40px"} />
      ) : (
      <Button
        variant="ghost"
        size="iconCompact"
        /* The anchor the dismiss focuses back to. This button UNMOUNTS while
           search is open, so no ref inside this component survives the round
           trip — the marker is an attribute and the row that swapped it out
           does the focusing. See DashboardTitleBar's `searchBar` handling and
           Dashboard's desktop feed strip. */
        data-search-trigger
        onClick={() => { filters.setSearchOpen(!filters.searchOpen); if (filters.filtersOpen) filters.setFiltersOpen(false); }}
        className={`btn-press focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))] ${filters.searchOpen || filters.searchQuery ? HEADER_ICON_ON : HEADER_ICON_OFF}${worded ? " gap-1.5 px-3" : ""}`}
        // V-100: the worded Search has the SAME width as its held-open slot, so the field's ✕ never lands on it.
        style={worded ? { width: SEARCH_WORDED_WIDTH } : undefined}
        aria-label="Search jobs"
        aria-expanded={filters.searchOpen}
      >
        <Search className="w-5 h-5" />
        {worded && <span data-toolbar-word="search" className={WORD_CLASS}>{wordInLang("jh.toolbar.search", "Search")}</span>}
      </Button>
      )}
      <BrowseFiltersButton filters={filters} filtersButtonRef={filtersButtonRef} />
    </>
  );
}

/**
 * Browse's Filters button, alone: the desktop cluster above and, on a phone, the end of the Jobs tabs row (owner
 * 2026-10-28: "search and filter should be next to gear"). Opening the sheet closes an open search, as before.
 */
/**
 * THE FILTERS BADGE COUNTS ONLY WHAT THE SHEET SETS (design audit area 04 #26, 11-18): a typed search lit a "1" on
 * Filters although search lives behind its own icon, not in the sheet. activeFilterCount still counts the search for the
 * "Filtered" heading, the empty copy and the sheet's Clear all (which clears the search too); only the button drops it.
 */
export function sheetFilterCount(filters: { activeFilterCount: number; searchQuery?: string | null }): number {
  return Math.max(0, filters.activeFilterCount - (filters.searchQuery ? 1 : 0));
}

export function BrowseFiltersButton({ filters, filtersButtonRef }: Pick<BrowseTasksActionsProps, "filters" | "filtersButtonRef">) {
  const count = sheetFilterCount(filters);
  const worded = useIsWebDesktop();
  return (
    <Button
      ref={filtersButtonRef}
      variant="ghost"
      size="iconCompact"
      onClick={() => { filters.setFiltersOpen(!filters.filtersOpen); if (filters.searchOpen) filters.setSearchOpen(false); }}
      className={`btn-press relative focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))] ${filters.filtersOpen || count > 0 ? HEADER_ICON_ON : HEADER_ICON_OFF}${worded ? ` ${WORDED_ICON_CLASS}` : ""}`}
      aria-label={count > 0 ? `Filters (${count} active)` : "Filters"}
      aria-expanded={filters.filtersOpen}
    >
      <SlidersHorizontal className="w-5 h-5" />
      {worded && <span data-toolbar-word="filters" className={WORD_CLASS}>{wordInLang("jh.toolbar.filters", "Filters")}</span>}
      {count > 0 && (
        <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-primary text-primary-foreground text-ds-9 font-bold flex items-center justify-center">
          {count}
        </span>
      )}
    </Button>
  );
}
