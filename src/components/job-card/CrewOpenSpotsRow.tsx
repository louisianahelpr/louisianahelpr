import { wordInLang } from "@/lib/i18n/inLang";

/** JOB-534 (audit 1216): one row per unfilled seat put a wall of identical "Open spot" rows (about 560px for a
 *  crew of 10) over the Applicants button. One row now: up to 4 overlapping dashed circles and the count. */
export function CrewOpenSpotsRow({ remaining }: { remaining: number }) {
  if (remaining <= 0) return null;
  return (
    <div data-open-spots="" className="flex min-h-14 items-center gap-3 py-1">
      <span aria-hidden className="flex shrink-0 -space-x-4">
        {Array.from({ length: Math.min(remaining, 4) }, (_, i) => (
          <span key={i} className="h-10 w-10 rounded-full border-2 border-dashed border-border bg-card" />
        ))}
      </span>
      <span className="text-ds-15 font-semibold text-muted-foreground">
        {remaining === 1 ? wordInLang("jw.crewOpenSpot", "1 open spot") : wordInLang("jw.crewOpenSpots", `${remaining} open spots`, { n: remaining })}
      </span>
    </div>
  );
}
