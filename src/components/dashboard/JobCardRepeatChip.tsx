import { Repeat } from "lucide-react";
import { rowPhrase } from "@/lib/i18n/language";
import { formatRecurrenceInterval, seriesSummary } from "@/lib/format";
import type { EnrichedJob } from "./types";

/**
 * JobCard's repeat chip (moved out for the component size limit).
 * JOB-518 (audit 1216): below 400px the whole chip was hidden, so a 12-visit series looked like a one-off on a phone.
 * The Repeat icon (about 12px) stays at every width; the words show from 400px up and a screen reader always hears them.
 * With no `iconClassName` (the feed's quiet row) it is the words alone, at every width.
 */
export function JobCardRepeatChip({ job, iconClassName }: { job: EnrichedJob; iconClassName?: string }) {
  const words = (
    <><span className="sr-only">{rowPhrase("Repeats: ")}</span>{rowPhrase(seriesSummary(job) ?? formatRecurrenceInterval(job.recurrence_interval))}</>
  );
  if (!iconClassName) return <span data-repeat-chip="">{words}</span>;
  return (
    <span className="shrink-0 flex items-center gap-1" data-repeat-chip="">
      <Repeat className={iconClassName} aria-hidden="true" />
      <span className="font-sans sr-only [@media(min-width:400px)]:not-sr-only">{words}</span>
    </span>
  );
}
