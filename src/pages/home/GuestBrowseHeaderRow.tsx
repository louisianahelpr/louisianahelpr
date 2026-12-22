import type { Ref } from "react";
import { BrowseSearchBar } from "@/components/dashboard/browseTasksToolbar/BrowseSearchBar";
import { BrowseTasksActions } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";

/**
 * Guest Jobs on the desktop website: member Browse's own search icon and Filters button (the SAME filter state and
 * sheet), at the right end of the "Jobs (4)" title row. Owner 12-21 (quiet list): the count is in the title, so the
 * separate "4 open jobs" row is gone (D-145, D-146: at zero it said so twice, and it left a hole in the row), and
 * "Post a job" is in the foot row. Nothing here is a signed-in action. Guard: src/test/guestBrowseWebHeaderRow.test.tsx.
 */
export function GuestBrowseHeaderRow({ filters, filtersButtonRef, autoFocusSearch }: {
  filters: ReturnType<typeof useDashboardFilters>;
  filtersButtonRef: Ref<HTMLButtonElement>;
  /** False for a visit that arrived with ?q= (F070: the field holds the word, unfocused). */
  autoFocusSearch: boolean;
}) {
  return (
    <div data-guest-browse-header="" className="-mr-3 flex min-h-11 items-center gap-1">
      {filters.searchOpen && <BrowseSearchBar filters={filters} autoFocus={autoFocusSearch} className="!w-[24rem] min-w-0" />}
      <BrowseTasksActions filters={filters} filtersButtonRef={filtersButtonRef} />
    </div>
  );
}
