/**
 * Jobs Browse's "filters on" row (owner 11-25: "move the category chips into the filter bc they take up too much space
 * here"). The All / Home / Yard / Moving & errands chip row left Browse; a category is picked in the Filters sheet,
 * where Category is the first section (buildJobFilterSections). What stays on the page is what is ON, each as one small
 * removable chip ("Home ×", "Saved ×"), the same RemoveFilterChip Declutter's row wears (DeclutterActiveFilters), so
 * a chosen category is still visible and one tap clears it. Nothing is drawn while nothing is on.
 * Guard: src/test/phoneCompactBrowse1125.test.tsx.
 */
import { RemoveFilterChip } from "@/components/ui/RemoveFilterChip";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { categoryFilterLabel, isJobCategoryGroupId } from "@/lib/jobCategoryGroups";
import { JOB_WHEN_OPTIONS } from "@/lib/jobWhenFilter";
import { payRangeLabel } from "@/components/dashboard/filterSheet/payRange";

/**
 * JOB-015 (Jobs small call Q20, built as recommended): every filter the sheet sets shows here as its own removable
 * pill, not only Category and Saved. Price, a distance that really ran, When, Urgent, Boosted and During my hours each
 * narrowed the feed with nothing on the page but the badge number. Each pill clears only its own filter; with 2 or
 * more on, "Clear all" clears them together. The fields are the feed's own (useDashboardFilters).
 */
export type JobPillFilters = {
  minBudget: string; setMinBudget: (v: string) => void;
  maxBudget: string; setMaxBudget: (v: string) => void;
  /** The picked radius, and whether it is really narrowing the feed (a radius with no position keeps every job). */
  nearbyMiles: number | null; nearbyApplied: boolean; setLocationFilter: (v: string) => void;
  jobWhen: string; setJobWhen: (v: string) => void;
  /** The listing-closing window (`?exp=`, set only by a saved or shared link now). It narrows the feed, so it gets a pill. */
  expiresWithin: string; setExpiresWithin: (v: string) => void;
  urgentOnly: boolean; setUrgentOnly: (v: boolean) => void;
  boostedOnly: boolean; setBoostedOnly: (v: boolean) => void;
  matchAvailability: boolean; setMatchAvailability: (v: boolean) => void;
  clearFilters: () => void;
};

/** The windows useDashboardFilters understands; any other `?exp=` value still keeps only jobs with a closing date. */
const CLOSES_WITHIN: Record<string, string> = { "24h": "Closes within 24 hours", "3d": "Closes within 3 days", "7d": "Closes within 7 days" };

type Pill = { key: string; label: string; clear: () => void };

export function jobFilterPills(f: JobPillFilters): Pill[] {
  const pills: Pill[] = [];
  if (f.minBudget || f.maxBudget) pills.push({ key: "price", label: payRangeLabel(f.minBudget, f.maxBudget), clear: () => { f.setMinBudget(""); f.setMaxBudget(""); } });
  if (f.nearbyApplied && f.nearbyMiles !== null) {
    pills.push({ key: "distance", label: wordInLang("jh.f.withinPill", `Within ${f.nearbyMiles} mi`, { n: f.nearbyMiles }), clear: () => f.setLocationFilter("") });
  }
  const when = JOB_WHEN_OPTIONS.find((o) => o.value && o.value === f.jobWhen);
  if (when) pills.push({ key: "when", label: wordInLang(`jh.f.when.${when.value}`, when.label), clear: () => f.setJobWhen("") });
  if (f.expiresWithin) {
    const closes = CLOSES_WITHIN[f.expiresWithin];
    pills.push({
      key: "closes",
      label: closes ? wordInLang(`jh.f.closesWithin.${f.expiresWithin}`, closes) : wordInLang("jh.f.closesWithin.other", "Has a closing date"),
      clear: () => f.setExpiresWithin(""),
    });
  }
  if (f.urgentOnly) pills.push({ key: "urgent", label: wordInLang("jh.f.urgent", "Urgent jobs"), clear: () => f.setUrgentOnly(false) });
  if (f.boostedOnly) pills.push({ key: "boosted", label: wordInLang("jh.f.boosted", "Boosted jobs"), clear: () => f.setBoostedOnly(false) });
  if (f.matchAvailability) pills.push({ key: "hours", label: wordInLang("jh.f.myHours", "During my hours"), clear: () => f.setMatchAvailability(false) });
  return pills;
}

/**
 * The chip's words for a category filter value: Post a job's group title, else the one category (a /search chip opens
 * /browse?cat=moving). Both read Spanish in Spanish (postJob.group.* / jc.*), so "Mudanzas" on /search is "Mudanzas ×" here.
 */
function jobCategoryPillLabel(value: string): string {
  return wordInLang(isJobCategoryGroupId(value) ? `postJob.group.${value}` : `jc.${value}`, categoryFilterLabel(value));
}

export function JobActiveFilters({ category, onClearCategory, savedOn = false, onClearSaved, filters }: {
  /** The feed's category filter (a group id, or a legacy single category), or null. */
  category: string | null;
  onClearCategory: () => void;
  /** The feed's "Only saved jobs" filter. */
  savedOn?: boolean;
  onClearSaved?: () => void;
  /** The rest of the feed's filters (JOB-015). Left out, only Category and Saved show, as before. */
  filters?: JobPillFilters;
}) {
  const pills: Pill[] = [];
  if (category) pills.push({ key: "category", label: jobCategoryPillLabel(category), clear: onClearCategory });
  if (filters) pills.push(...jobFilterPills(filters));
  if (savedOn && onClearSaved) pills.push({ key: "saved", label: wordInLang("section.chipSaved", "Saved"), clear: onClearSaved });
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
      {filters && pills.length >= 2 && (
        <li>
          <Button type="button" variant="link" size="sm" data-active-filter="clear-all" onClick={filters.clearFilters}
            className="px-1 text-ds-13 font-medium text-foreground underline underline-offset-2">
            {wordInLang("jh.f.clearAll", "Clear all")}
          </Button>
        </li>
      )}
    </ul>
  );
}
