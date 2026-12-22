import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The guest /browse empty state's way forward.
 *
 * Filtered: widen the radius / show every distance, or clear the filters (one filled button, the way out of the empty
 * screen; D-054). Unfiltered: one filled "Get job alerts" and nothing else (owner 12-21, quiet list, D-003: the page
 * offered 8 things to tap over an empty list). Declutter is a tab above, "Post a job" is in the foot row.
 * Guard: src/test/quietJobRows1221.test.tsx.
 */
export function GuestEmptyStateActions({
  hasFilters,
  nearbyActive,
  nextMiles,
  onWiden,
  onShowAllLocations,
  onClearFilters,
  clearLabel = "Clear filters",
  onNotify,
}: {
  hasFilters: boolean;
  nearbyActive: boolean;
  /** null past 50 mi: only "Show every distance" (JOB-039). */
  nextMiles: number | null;
  onWiden: () => void;
  onShowAllLocations: () => void;
  onClearFilters: () => void;
  /** J10: "Clear search" when only a typed search narrows the feed (browseEmptyCopy.ts). */
  clearLabel?: string;
  onNotify: () => void;
}) {
  if (hasFilters) {
    return nearbyActive ? (
      <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-3">
        {nextMiles !== null && (
          <Button type="button" variant="link" size="sm" onClick={onWiden}>
            {wordInLang("jh.empty.widenTo", `Widen to ${nextMiles} mi`, { miles: nextMiles })}
          </Button>
        )}
        <Button type="button" variant="link" size="sm" className="text-muted-foreground" onClick={onShowAllLocations}>
          {wordInLang("jh.empty.allLocations", "Show every distance")}
        </Button>
      </div>
    ) : (
      <Button type="button" onClick={onClearFilters} className="min-w-[240px] max-w-full rounded-full font-semibold">
        {clearLabel}
      </Button>
    );
  }
  return <GuestAlertsButton onNotify={onNotify} />;
}

/** The one filled button at the end of the Jobs list, signed out and signed in (JobsEndCard), and on the signed-out empty
 *  screen. */
export function GuestAlertsButton({ onNotify }: { onNotify: () => void }) {
  return (
    <Button type="button" onClick={onNotify} data-guest-alerts="" className="min-w-[240px] max-w-full rounded-full font-semibold">
      {wordInLang("g.notifyWorkLands", "Get job alerts")}
    </Button>
  );
}
