import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The guest /browse empty state's way forward.
 *
 * Filtered: widen the radius / show every distance, or clear the filters (one filled button, the way out of the empty
 * screen; D-054). Unfiltered: "Get job alerts", with "Post a job" first beside it on the wide site (owner 12-30, question 30,
 * GRO-09). On a phone "Post a job" already stands in the foot row in view, so the empty page keeps the one button there.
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
  return <GuestEmptyDoors onNotify={onNotify} />;
}

/** Side by side, so the second button adds no height and nothing under it moves (the raw-HTML page draws the alerts button alone). */
function GuestEmptyDoors({ onNotify }: { onNotify: () => void }) {
  const wide = useIsWebDesktop();
  if (!wide) return <GuestAlertsButton onNotify={onNotify} />;
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <Button asChild className="min-w-[240px] max-w-full rounded-full font-semibold">
        <Link to="/post-job" data-guest-post="">{wordInLang("jh.empty.postJob", "Post a job")}</Link>
      </Button>
      <GuestAlertsButton onNotify={onNotify} quiet />
    </div>
  );
}

/** The one filled button at the end of the Jobs list, signed out and signed in (JobsEndCard), and on the signed-out empty
 *  screen (`quiet`: outlined there on the wide site, after Post a job). */
export function GuestAlertsButton({ onNotify, quiet = false }: { onNotify: () => void; quiet?: boolean }) {
  return (
    <Button type="button" variant={quiet ? "outline" : "default"} onClick={onNotify} data-guest-alerts="" className="min-w-[240px] max-w-full rounded-full font-semibold">
      {wordInLang("g.notifyWorkLands", "Get job alerts")}
    </Button>
  );
}
