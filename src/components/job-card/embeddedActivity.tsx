import { useState, type ReactNode } from "react";
import { inLang } from "./cardLineLang";
import { wordInLang } from "@/lib/i18n/inLang";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { StatusBoxes } from "@/components/sections/StatusBoxes";
import { InlineListSearch } from "@/components/sections/InlineListSearch";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { SearchTriggerSlot } from "@/components/ui/ScreenHeaderRow";
import { JOBS_TOOLBAR_ROW } from "@/components/sections/jobsToolbar";
import { POSTED_GROUP_LABEL, WORKING_GROUP_LABEL, postedGroupWords } from "@/components/job-card/ActivityBucketGroups";
import { WORKING_CHIPS, WORKING_CHIP_LABEL } from "@/lib/activityBuckets";
import { JobsListLoadingFrame } from "@/components/JobsSectionSkeleton";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";

/**
 * The status chips over Jobs & Posts > Posted / Working (owner, 2026-10-19), after "All": every bucket, in the job's
 * own order. "Cancelled" joined them on 2026-10-28 (owner: "are we missing a button for cancelled?"); it wears each
 * tab's own word for that bucket (Posted "Cancelled or expired", Working "Not picked"), and its count shows only when there is
 * one, like Done's. The collapsed Cancelled row at the foot of All stays, as Done's does: All is the overview, the
 * chip is the filter. Guard: src/test/activityOpensOnFirstBucketWithItems.test.ts.
 */
export const BOX_BUCKETS = ["needs_you", "waiting", "scheduled", "done", "cancelled"] as const;

/**
 * The status filters with the SAME words the status boxes show (H4, Cowork
 * audit 2026-10-20): the empty state and its jump button used the old filter
 * labels ("Scheduled") under boxes that say Upcoming / Booked / Not picked.
 */
export function boxLabelledFilters<F extends { key: string; label: string }>(tab: "posted" | "applied", filters: readonly F[]): F[] {
  const words: Record<string, string> = tab === "posted" ? POSTED_GROUP_LABEL : WORKING_GROUP_LABEL;
  return filters.map((f) => ({ ...f, label: words[f.key] ?? f.label }));
}

/** Tap a status chip = only that group; tap the lit chip again (or All) = every group ("all"). */
export function nextBoxFilter(current: string, tapped: string): string {
  return current === tapped ? "all" : tapped;
}

/**
 * The section's top bar + tabs. Jobs hands a function (JobsSection's makeHeader) so the tab's search can ride in the
 * tabs row (desktop, `end`) or the top bar (phone, `search`); a plain node (component tests) is drawn as is, with no
 * search in it.
 */
export type EmbeddedHeader = ReactNode | ((row?: { end?: ReactNode; search?: ReactNode }) => ReactNode);

/** The section's top bar + tabs (with this tab's search icon beside the gear), then the status boxes that filter the list. */
export function EmbeddedActivityHeader({
  header,
  tab,
  statusFilter,
  counts,
  onFilter,
  search,
  onSearch,
}: {
  header: EmbeddedHeader;
  tab: "posted" | "applied";
  statusFilter: string;
  counts: Record<string, number>;
  onFilter: (next: string) => void;
  /** The tab's own list search (useActivityFilters' searchQuery, mirrored to ?q=). */
  search: string;
  onSearch: (next: string) => void;
}) {
  // F107 (owner 11-09): Posted's chips are its five buckets; Working's are Needs you · Applied · Active · Completed.
  const chips: readonly string[] = tab === "posted" ? BOX_BUCKETS : WORKING_CHIPS;
  // Area 03 H3 (design audit 11-18): Posted's chips in Spanish too (they stayed English under Español).
  const { t } = useLanguage();
  // Audit 11-30 High #4: Working's chips in Spanish too ("Needs you" and "Applied" stayed English under Español).
  const labels: Record<string, string> = tab === "posted" ? postedGroupWords(t) : Object.fromEntries(Object.entries(WORKING_CHIP_LABEL).map(([k, v]) => [k, wordInLang(`jh.w.${k}`, v)]));
  const noRows = !search.trim() && Object.values(counts).every((n) => !n);
  // Desktop: the icon by the gear opens in place and its box fills the tabs row's rest while open. A phone's search is
  // the top bar's field (owner 11-08, the Vinted header), so it takes no room from a tab or a chip (audit F20).
  const desktop = useIsWebDesktop();
  const [searchOpen, setSearchOpen] = useState(false);
  const value = chips.includes(statusFilter) ? statusFilter : null;
  // THE SEARCH SITS BESIDE THE GEAR (owner 2026-10-31, Jobs > Posted at 375: "move it up into the tab row next to the
  // gear"): the icon ends the tabs row before the gear, as on Browse (owner 2026-10-28: "search and filter should be
  // next to gear"), and still opens IN PLACE, leftward (owner 2026-10-27). While the field is open the magnifier's 40px
  // box is HELD after it (src/test/searchDismissAndOverlay.test.tsx), so a tap on the X never lands on the trigger.
  // Guards: src/test/jobsSearchIsAnIcon.test.tsx, src/test/searchKeepsLitChip.test.tsx.
  const searchEnd = (
    <div data-activity-search-controls="" className={`flex items-center gap-0 self-center ${searchOpen ? "ml-2 min-w-0 flex-1" : "-ml-1 shrink-0"}`}>
      <InlineListSearch value={search} onChange={onSearch} label={tab === "posted" ? inLang("cl.search.posted", "Search posted jobs") : inLang("cl.search.working", "Search jobs you're working on")} onOpenChange={setSearchOpen} fill />
      {searchOpen && <SearchTriggerSlot width="40px" />}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      {/* Phone (owner 11-08, the Vinted header): the tab's search is the top bar's field. Desktop: the icon by the gear. */}
      {typeof header === "function"
        ? header(desktop ? { end: searchEnd } : { search: <SectionSearchBar noun={tab === "posted" ? "posted jobs" : "jobs you're working on"} home="/jobs" value={search} onChange={onSearch} /> })
        : header}
      {/* The same row box as Browse's "N jobs" row (jobsToolbar.ts, owner 2026-10-27).
          Q2610: no chips over a tab with nothing in any bucket (the empty card says what to do); they cut off at
          375 ("Upcomi") over an empty list. */}
      {!noRows && <div data-jobs-toolbar="" className={JOBS_TOOLBAR_ROW}>
        <div className="min-w-0 flex-1">
          <StatusBoxes
            boxes={chips.map((k) => ({ key: k, label: labels[k], count: counts[k] ?? 0, hot: k === "needs_you" }))}
            value={value}
            onToggle={(k) => onFilter(nextBoxFilter(statusFilter, k))}
            // `all` is the length of the very list "All" shows (activityFilters: postedJobs.length / appliedApps.length).
            allCount={counts.all}
            emptyLine={false}
            // HELP-WORKIN (lead 10-31): the same right-edge fade as Declutter's chip row (AUD31-4); at 360 the 4th chip
            // starts past the edge, and the fade says the row scrolls.
            fade
            allLabel={t("jp.all")}
          />
        </div>
      </div>}
    </div>
  );
}

/** While the list loads, the section's top bar + tabs stay put over status-box and card bones (JobsSectionSkeleton). */
export function EmbeddedActivityLoading({ header, tab }: { header: EmbeddedHeader; tab: "posted" | "applied" }) {
  return <JobsListLoadingFrame header={typeof header === "function" ? header() : header} tab={tab} />;
}
