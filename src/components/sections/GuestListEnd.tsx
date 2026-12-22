import { Button } from "@/components/ui/button";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The end of the signed-out Jobs list. Owner 12-21 (quiet list, D-053): one filled "Get job alerts", the same button the
 * empty screen shows, and nothing else. While a distance narrows the list, "Widen to 25 mi" stays above it as a plain
 * link, because it is the way to see more. Members keep their own end card (JobsEndCard).
 * Guard: src/test/quietJobRows1221.test.tsx.
 */
export function GuestListEnd({ filters, onNotify }: { filters: ReturnType<typeof useDashboardFilters>; onNotify: () => void }) {
  const miles = filters.nearbyMiles ?? 0;
  const next = miles < 5 ? 10 : miles < 10 ? 25 : miles < 25 ? 50 : null;
  return (
    <div className="flex flex-col items-center gap-2 pb-6 pt-8" data-guest-list-end="">
      {filters.nearbyApplied && (
        <Button type="button" variant="link" size="sm" onClick={() => filters.setLocationFilter(next ? `nearby:${next}` : "")}>
          {next ? wordInLang("decl.widenTo", `Widen to ${next} mi`, { miles: next }) : wordInLang("decl.anyDistance", "Any distance")}
        </Button>
      )}
      <GuestAlertsButton onClick={onNotify} />
    </div>
  );
}

/** The one filled button of the signed-out Jobs list: after the rows and on the empty screen. */
export function GuestAlertsButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" onClick={onClick} data-guest-alerts="" className="min-w-[240px] max-w-full rounded-full font-semibold">
      {wordInLang("g.notifyWorkLands", "Get job alerts")}
    </Button>
  );
}
