import { useState } from "react";
import "@/lib/i18n/enJobCard";
import { useSearchParams } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";

/**
 * FTU-0213: a saved search's "3 new" opens Browse with `new=<when the member last looked>` (savedSearches.resultsPath).
 * A job posted after that is one the count meant (saved_search_new_counts: created_at after the last look), and wears
 * a small "New" over its row, the way Declutter's Browse does (BUY-53).
 */
const FILTER_KEYS = ["q", "cat", "min", "max", "loc", "exp", "when", "avail", "boost", "urgent"] as const;

/** The instant `new=` names, or null. Null again once the search on screen is no longer the one that was opened. */
export function useNewJobsSince(): number | null {
  const [params] = useSearchParams();
  const raw = params.get("new") ?? "";
  const search = FILTER_KEYS.map((k) => params.get(k) ?? "").join("\n");
  const [opened, setOpened] = useState({ raw, search });
  // A second saved search opened over the first: its own filters are the ones that count.
  if (opened.raw !== raw) setOpened({ raw, search });
  const at = Date.parse(raw);
  return Number.isFinite(at) && (opened.raw !== raw || opened.search === search) ? at : null;
}

export function isNewJob(job: { created_at?: string | null }, since: number | null | undefined): boolean {
  return since != null && !!job.created_at && Date.parse(job.created_at) > since;
}

/** "New" over a job's row, in the same small caption the feed uses for "25 mi away". */
export function NewJobLabel() {
  const { t } = useLanguage();
  return <p data-new-job="" className="pb-1 text-ds-12 font-semibold text-primary">{t("jobCard.new")}</p>;
}
