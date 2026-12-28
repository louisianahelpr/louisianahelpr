import { Bookmark } from "lucide-react";
import { EmptyState, MAIN_TAB_EMPTY_BODY_LINES } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";

/** The saved-ids read, as the saved-only feed needs it (Q1701). */
export interface SavedRead {
  /** The read failed and nothing was read, so "no saved ids" means nothing. */
  failed: boolean;
  /** Re-reads the saved ids (not a React Query `retry` rule: queryRetryPolicy). */
  onRetry: () => void;
  /** The re-read is in flight: the retry button is disabled meanwhile. */
  retrying: boolean;
  /**
   * How many jobs the viewer has saved, shown or not (Q1739). Above zero with
   * an empty list means every saved job is closed, filled, applied to or
   * passed on: "Nothing saved yet" would be false.
   */
  total?: number;
}

// JOB-029: read at render (wordInLang), so a Spanish reader gets Spanish.
const NOTHING_SAVED = () => ({
  title: wordInLang("jh.saved.nothingTitle", "Nothing saved yet"),
  // FTU-0356 (fix queue 12-03): cards carry no bookmark (owner), so the words say where it is: at the top of an open job.
  body: wordInLang("jh.saved.nothingBody", "Open a job and tap the bookmark at the top to keep it here. Saved jobs stay until you unsave them or they're filled."),
});
const NONE_OPEN = () => ({
  title: wordInLang("jh.saved.noneOpenTitle", "None of your saved jobs are open"),
  body: wordInLang("jh.saved.noneOpenBody", "Each one was filled or closed, or is one you applied to or passed on. Open a job and tap the bookmark at the top to keep it here."),
});

const FILTERED_OUT = () => ({
  title: wordInLang("jh.saved.filteredTitle", "None of your saved jobs match these filters"),
  body: wordInLang("jh.saved.filteredBody", "Clear the other filters to see every saved job that's still open."),
});

/**
 * What the saved-only browse feed shows when it has no saved job to list.
 * Moved out of BrowseTasksFeed (component-size ratchet).
 */
export function SavedOnlyState({ savedRead, hiddenByFilters = false, onClearFilters }: {
  savedRead?: SavedRead;
  /** JFI-08: a saved job is open and only another filter hides it, so "each one was filled or closed" is false. */
  hiddenByFilters?: boolean;
  /** Clears every filter but "Saved jobs only". */
  onClearFilters?: () => void;
}) {
  if (!savedRead?.failed) {
    /* Nothing saved: before the generic empty state, whose
       `filters.filteredJobs` is full (jobs exist, none saved). EmptyState,
       never ErrorState (Q1644): ErrorState said "Hiccup on our end" and
       reported each showing as an error screen for a correct empty list.
       A main-tab empty page (Q1558): no wrapper padding and the shared body
       and action rows, so its circle, title and text sit where My Posts',
       My Jobs' and Messages' do (it sat 38px lower at 375 on prod,
       2026-10-13: the wrapper's pt-4 plus no button row). */
    /* Q1739: jobs ARE saved, but every one is closed, filled, applied to or
       passed on, so "Nothing saved yet" would be false. */
    const copy = hiddenByFilters ? FILTERED_OUT() : (savedRead?.total ?? 0) > 0 ? NONE_OPEN() : NOTHING_SAVED();
    return (
      <div className="flex-1 min-h-0 flex">
        <EmptyState icon={Bookmark}
          title={copy.title}
          body={copy.body}
          bodyLines={MAIN_TAB_EMPTY_BODY_LINES}
          action={hiddenByFilters && onClearFilters
            ? <Button variant="outline" onClick={onClearFilters}>{wordInLang("pub.browse.clearFilters", "Clear filters")}</Button>
            : undefined}
        />
      </div>
    );
  }
  /* Q1701: the saved ids were never read, so an empty list here is a
     failure, not "Nothing saved yet". */
  return (
    <div className="px-3 pt-4 flex-1 min-h-0 flex">
      <ErrorState
        title={wordInLang("jh.saved.loadFailed", "We couldn't load your saved jobs.")}
        body={wordInLang("pub.retryBody", "Try again. If it sticks, our end is having a hiccup, not yours.")}
        onRetry={savedRead.onRetry}
        retryDisabled={savedRead.retrying}
      />
    </div>
  );
}
