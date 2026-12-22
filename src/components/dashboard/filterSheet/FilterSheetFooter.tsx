import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { hapticLight } from "@/lib/haptics";

/**
 * Board 24's sticky footer: "Clear all" as an olive text link on the left
 * (never the old rust-tinted button: rust is money only) and the ONE primary
 * button on the right, which closes the panel onto the results.
 *
 * TRUTH RULE (lead, board 24): the button prints a number only when the
 * caller hands it an exact count for the whole filtered set. Anything else
 * (`null`/`undefined`: more pages still to load, the list still loading)
 * reads "Show jobs" with no number. Zero reads "No jobs match", not "Show 0".
 */
function filterResultsLabel(
  resultCount: number | null | undefined,
  [one, many]: readonly [string, string],
): string {
  // Area 04 #2 (11-18): the jobs sheet's button in the reader's language (other sheets keep their English nouns).
  if (many === "jobs") {
    if (resultCount === null || resultCount === undefined) return wordInLang("jh.f.showJobs", "Show jobs");
    if (resultCount === 0) return wordInLang("jh.f.noJobs", "No jobs match");
    if (resultCount === 1) return wordInLang("jh.f.showOne", "Show 1 job");
    return wordInLang("jh.f.showN", `Show ${resultCount} jobs`, { n: resultCount });
  }
  // Audit 12-1 #41: Declutter's sheet ("items") too.
  if (many === "items") {
    if (resultCount === null || resultCount === undefined) return wordInLang("decl.sheet.showItems", "Show items");
    if (resultCount === 0) return wordInLang("decl.sheet.noItems", "No items match");
    if (resultCount === 1) return wordInLang("decl.sheet.showOne", "Show 1 item");
    return wordInLang("decl.sheet.showN", `Show ${resultCount} items`, { n: resultCount });
  }
  if (resultCount === null || resultCount === undefined) return `Show ${many}`;
  if (resultCount === 0) return `No ${many} match`;
  return `Show ${resultCount} ${resultCount === 1 ? one : many}`;
}

export function FilterSheetFooter({
  activeFilterCount,
  onClearAll,
  onDone,
  resultCount,
  resultNoun,
  compact = false,
}: {
  activeFilterCount: number;
  onClearAll?: () => void;
  onDone: () => void;
  resultCount?: number | null;
  resultNoun: readonly [string, string];
  /** The desktop drop-down's slim footer: a small "Show N" on the right, on
   *  the panel's own card tone (FilterDropdown). */
  compact?: boolean;
}) {
  const bar = compact
          ? "sticky bottom-0 z-10 shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 border-t border-[hsl(var(--bark)/0.10)] bg-[hsl(var(--popover))]"
          : "sticky bottom-0 z-10 shrink-0 flex items-center justify-between gap-4 px-5 pt-3 pb-[max(0.75rem,var(--safe-area-bottom,0px))] border-t border-[hsl(var(--bark)/0.12)] bg-premium-page";
  // D-054: "No jobs match" was the big green button's label, a status dressed as an action. At zero it is plain text
  // beside an outlined Clear all (nothing to clear: the outlined button closes the sheet).
  if (resultCount === 0) {
    const clears = !!onClearAll && activeFilterCount > 0;
    return (
      <div data-testid="filter-sheet-footer" className={bar}>
        <p role="status" className={`${compact ? "text-ds-13" : "text-ds-15"} min-w-0 text-foreground`}>
          {filterResultsLabel(resultCount, resultNoun)}
        </p>
        <Button
          type="button"
          variant="outline"
          size={compact ? "sm" : undefined}
          onClick={() => {
            hapticLight();
            if (clears) onClearAll?.();
            else onDone();
          }}
        >
          {clears ? wordInLang("jh.f.clearAll", "Clear all") : wordInLang("jh.f.close", "Close")}
        </Button>
      </div>
    );
  }
  return (
    <div
      data-testid="filter-sheet-footer"
      className={bar}
    >
      {/* Design audit r2 #50: 16px semibold olive (was 13px), so it reads as an action beside the 56px primary. */}
      {onClearAll ? (
        <button
          type="button"
          disabled={activeFilterCount === 0}
          onClick={() => {
            hapticLight();
            onClearAll();
          }}
          className={`${compact ? "min-h-9 text-ds-13" : "min-h-11 text-ds-16"} px-1 font-semibold btn-press disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-ds-md`}
          style={{ color: "hsl(var(--bark))" }}
        >
          {wordInLang("jh.f.clearAll", "Clear all")}
        </button>
      ) : (
        <span />
      )}
      <Button
        type="button"
        variant="primary"
        size={compact ? "sm" : undefined}
        className={compact ? "px-4 text-ds-13" : "flex-1 max-w-xs"}
        aria-live="polite"
        onClick={() => {
          hapticLight();
          onDone();
        }}
      >
        {filterResultsLabel(resultCount, resultNoun)}
      </Button>
    </div>
  );
}
