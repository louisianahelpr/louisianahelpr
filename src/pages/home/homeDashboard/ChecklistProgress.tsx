import { ChevronRight } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";
import "@/lib/i18n/enHome";
import { t as tr } from "@/lib/i18n/language";

/**
 * A first-week checklist as ONE progress line (design audit A D2, owner approved 11-08): "<title> · 1 of 3", a segmented
 * bar (one segment per step, olive when done), then "Next: <the first step not done>" which goes where that step is
 * done. Shared by the first-job card and the poster's first-job card (UX-5) so the two look alike; its own file (land #5160, Q178) so the
 * poster's card, on Home's first screen, does not bring FirstJobHome.tsx with it.
 * Guards: src/test/posterFirstJobCard.test.tsx, src/test/homeChecklistOneLine.test.tsx.
 */
export function ChecklistProgress({ title, subtitle, steps, rows, trailing }: {
  title: string;
  /** First launch 12-03: one muted line right under the title row (Get started: "Start anywhere. It's all one account."). */
  subtitle?: string;
  steps: { key: string; label: string; done: boolean; go: () => void }[];
  /** Drawn in place of the one "Next:" line: Home's Get started guide lists every step as its own row (owner 11-14,
   *  GetStartedGuide.tsx draws them, so their code loads with the guide and not with Home's first screen). */
  rows?: React.ReactNode;
  /** Beside the count, at the end of the title line (the guide's "Hide"). */
  trailing?: React.ReactNode;
}) {
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  return (
    <div data-checklist-progress="" className="flex flex-col">
      <div className="flex items-baseline gap-1.5">
        <h2 className="text-ds-15 font-semibold text-foreground">{title}</h2>
        <span className="text-ds-13 text-muted-foreground">· {tr("home.ck.count", { done: doneCount, total: steps.length })}</span>
        {trailing && <span className="ml-auto">{trailing}</span>}
      </div>
      {subtitle && <p data-checklist-subtitle="" className="mt-0.5 text-ds-13 text-muted-foreground">{subtitle}</p>}
      <div role="progressbar" aria-label={tr("home.ck.aria", { title, done: doneCount, total: steps.length })} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount} className="mt-2 flex gap-1">
        {/* Filled left to right by the count (coordinator 11-15: "2 of 4" lit segments 3 and 4 when the two done steps
            were listed last). The bar is a count, not a map of which step is done; the rows say that. */}
        {steps.map((s, i) => (
          <span key={s.key} data-segment={i} data-filled={i < doneCount ? "" : undefined} className={`h-1.5 flex-1 rounded-full ${i < doneCount ? "bg-primary" : "bg-border"}`} />
        ))}
      </div>
      {rows ?? (next && (
        <ListRow onClick={next.go} data-checklist-next={next.key} className="gap-1.5 px-0 py-0 text-ds-13 text-muted-foreground">
          <span className="min-w-0 flex-1">{tr("home.ck.next")} <span className="font-semibold text-foreground">{next.label}</span></span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </ListRow>
      ))}
    </div>
  );
}
