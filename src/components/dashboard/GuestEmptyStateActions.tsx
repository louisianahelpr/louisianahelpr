import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The guest /browse empty state's way forward (moved out of DashboardGuest,
 * Q1312, to keep that page under its component-size ratchet; markup and
 * copy unchanged).
 *
 * Filtered: widen the radius / show all locations, or clear the filters.
 * Unfiltered: "Notify me when work lands" and (F019, owner UI audit 11-09: a guest who finds no jobs hit a dead end)
 * "Browse used items for sale (Declutter)" (FTU-0154, Q3-39: it says what Declutter is). No "Or hire someone for a job" (visual check 2, 12-03): the app look's tab row and
 * the desktop count row both carry "+ Post a job", so a second way to post under "Nothing today" said it twice.
 * Guard: src/test/firstLaunchPolish1203.test.tsx.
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
  onDeclutter,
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
  /** Omitted while Declutter is closed to everyone (first launch 12-03 review): the link would offer a closed section. */
  onDeclutter?: () => void;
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
      <Button type="button" variant="link" size="sm" onClick={onClearFilters}>
        {clearLabel}
      </Button>
    );
  }
  /* Unfiltered empty state used to pass NO action, so a visitor who landed on
     Browse before any jobs were posted read "check back soon" and had nowhere
     to go — a dead end at the exact moment they were most curious. The
     signed-in version of this same state offers two ways forward; the guest
     one offered none. They are named for what the visitor wants rather than
     for the gate: watching for work (hiring is "+ Post a job" beside the list). */
  return (
    <div className="flex flex-col items-center gap-2.5">
      {/* `outline`, not the filled primary. This is an EMPTY state — there is
          nothing here to act on, so a full-weight green CTA slab was shouting
          about an absence. The outline keeps the way forward available without
          making "no jobs today" look like the most important thing on the
          screen. */}
      {/* size="sm" is the 44px (h-11) height this button always had; px-5 and
          text-ds-16 keep its old width and type (it used to hand-set h-11). */}
      <Button
        variant="outline"
        size="sm"
        onClick={onNotify}
        className="px-5 text-ds-16 font-semibold"
      >
        {wordInLang("g.notifyWorkLands", "Get job alerts")}
      </Button>
      {onDeclutter && (
        <Button type="button" variant="link" size="sm" className="text-muted-foreground" onClick={onDeclutter}>
          {wordInLang("g.declutterWhileYouWait", "Browse used items for sale (Declutter)")}
        </Button>
      )}
    </div>
  );
}
