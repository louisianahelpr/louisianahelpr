/**
 * Jobs Browse's "filters on" row (owner 11-25: "move the category chips into the filter bc they take up too much space
 * here"). The All / Home / Yard / Moving & errands chip row left Browse; a category is picked in the Filters sheet,
 * where Category is the first section (buildJobFilterSections). What stays on the page is what is ON, each as one small
 * removable chip ("Home ×", "Saved ×"), the same RemoveFilterChip Declutter's row wears (DeclutterActiveFilters), so
 * a chosen category is still visible and one tap clears it. Nothing is drawn while nothing is on.
 * Guard: src/test/phoneCompactBrowse1125.test.tsx.
 */
import { RemoveFilterChip } from "@/components/ui/RemoveFilterChip";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { payRangeLabel } from "@/components/dashboard/filterSheet/payRange";
import { wordInLang } from "@/lib/i18n/inLang";
import { categoryFilterLabel, isJobCategoryGroupId } from "@/lib/jobCategoryGroups";

/**
 * The chip's words for a category filter value: Post a job's group title, else the one category (a /search chip opens
 * /browse?cat=moving). Both read Spanish in Spanish (postJob.group.* / jc.*), so "Mudanzas" on /search is "Mudanzas ×" here.
 */
export function jobCategoryPillLabel(value: string): string {
  return wordInLang(isJobCategoryGroupId(value) ? `postJob.group.${value}` : `jc.${value}`, categoryFilterLabel(value));
}

/** The Filters sheet's other choices the feed holds (useDashboardFilters). */
export type JobFilterState = Pick<ReturnType<typeof useDashboardFilters>,
  "minBudget" | "maxBudget" | "setMinBudget" | "setMaxBudget" | "locationFilter" | "setLocationFilter" | "nearbyApplied"
  | "jobWhen" | "setJobWhen" | "expiresWithin" | "setExpiresWithin" | "matchAvailability" | "setMatchAvailability"
  | "boostedOnly" | "setBoostedOnly" | "urgentOnly" | "setUrgentOnly" | "clearFilters">;

/**
 * JOB-015: a chip for each choice that narrows the list. Price, distance and date narrowed it with no sign but a small
 * number on the Filters button; the words are the sheet's own, and Declutter's row already did this.
 */
function sheetPills(f: JobFilterState): { key: string; label: string; clear: () => void }[] {
  const pills: { key: string; label: string; clear: () => void }[] = [];
  if (f.minBudget || f.maxBudget) pills.push({ key: "price", label: payRangeLabel(f.minBudget, f.maxBudget), clear: () => { f.setMinBudget(""); f.setMaxBudget(""); } });
  // Only a distance that ran: with no location the list still shows every job (nearbyUnavailable).
  if (f.nearbyApplied) {
    const mi = parseFloat(f.locationFilter.slice("nearby:".length));
    pills.push({ key: "distance", label: wordInLang("jh.f.chipWithin", `Within ${mi} mi`, { n: mi }), clear: () => f.setLocationFilter("") });
  }
  if (f.jobWhen) pills.push({ key: "when", label: f.jobWhen === "today" ? wordInLang("jh.f.when.today", "Today") : wordInLang("jh.f.when.next7", "Next 7 days"), clear: () => f.setJobWhen("") });
  if (f.expiresWithin) pills.push({ key: "ending", label: wordInLang("jh.f.sort.ending_soon", "Ending soon"), clear: () => f.setExpiresWithin("") });
  if (f.urgentOnly) pills.push({ key: "urgent", label: wordInLang("jh.f.urgent", "Urgent jobs"), clear: () => f.setUrgentOnly(false) });
  if (f.boostedOnly) pills.push({ key: "boosted", label: wordInLang("jh.f.boosted", "Boosted jobs"), clear: () => f.setBoostedOnly(false) });
  if (f.matchAvailability) pills.push({ key: "hours", label: wordInLang("jh.f.myHours", "During my hours"), clear: () => f.setMatchAvailability(false) });
  return pills;
}

export function JobActiveFilters({ category, onClearCategory, savedOn = false, onClearSaved, filters }: {
  /** The feed's category filter (a group id, or a legacy single category), or null. */
  category: string | null;
  onClearCategory: () => void;
  /** The feed's "Only saved jobs" filter. */
  savedOn?: boolean;
  onClearSaved?: () => void;
  /** The sheet's other choices (JOB-015). */
  filters?: JobFilterState;
}) {
  const pills: { key: string; label: string; clear: () => void }[] = [];
  if (category) pills.push({ key: "category", label: jobCategoryPillLabel(category), clear: onClearCategory });
  if (savedOn && onClearSaved) pills.push({ key: "saved", label: wordInLang("section.chipSaved", "Saved"), clear: onClearSaved });
  if (filters) pills.push(...sheetPills(filters));
  if (pills.length === 0) return null;
  return (
    <ul aria-label={wordInLang("decl.filtersOn", "Filters on")} data-active-filters="jobs" className="flex flex-wrap gap-2 pb-1">
      {pills.map((p) => (
        <li key={p.key}>
          <RemoveFilterChip
            data-active-filter={p.key}
            aria-label={wordInLang("decl.removeFilter", `Remove filter: ${p.label}`, { label: p.label })}
            onClick={p.clear}
          >
            {p.label}
          </RemoveFilterChip>
        </li>
      ))}
      {filters && pills.length > 1 && (
        <li>
          <InlineTextButton data-clear-all-filters="" onClick={filters.clearFilters} className="inline-flex min-h-11 items-center text-ds-13 font-semibold text-primary underline underline-offset-2">
            {wordInLang("jh.f.clearAll", "Clear all")}
          </InlineTextButton>
        </li>
      )}
    </ul>
  );
}
