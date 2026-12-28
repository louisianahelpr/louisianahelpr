import type { ReactNode } from "react";
import { Repeat } from "lucide-react";
import { formatJobDateYear, weekdayList } from "@/lib/dateUtils";
import "@/lib/i18n/enPostJob";
import "@/lib/i18n/enPostJobMore";
import { useLanguage } from "@/lib/i18n/language";

/**
 * Review's "Repeats" row (moved out of CheckoutStep unchanged, 2026-10-29, to pay for A2-C33/C36's lines).
 * The days AND the visit count, because the total below is for the FIRST visit only: every later one is paid for
 * a few days ahead. A poster committing to twelve visits must see twelve, next to the one-visit
 * total, at the moment they pay. The old row said "weekly until 3 Nov", which named neither.
 * JPO-13: the last date carries its year when it is not this one. JPO-07: in the reader's language.
 */
export function CheckoutRepeatsRow({ recurrenceDays, visitCount, endDate, label }: {
  /** The row's label drawn as its neighbours are (a link to its form screen); absent: plain words. */
  label?: ReactNode;
  recurrenceDays: number[];
  visitCount: number;
  endDate: string;
}) {
  const { t: tr } = useLanguage();
  if (recurrenceDays.length === 0) return null;
  const visits = visitCount === 1 ? tr("pjm.rep.visit") : tr("pjm.rep.visits", { n: visitCount });
  return (
    <div className="px-4 py-3 flex items-start gap-3">
      {label ?? (
        <span className="text-ds-12 text-muted-foreground w-20 shrink-0 pt-0.5 flex items-center gap-1">
          <Repeat className="w-3 h-3" />{tr("postJob.f.repeats")}
        </span>
      )}
      <p className="flex-1 text-ds-13 text-foreground text-right">
        {weekdayList(recurrenceDays)}
        {" · "}
        {endDate ? tr("pjm.rep.through", { visits, date: formatJobDateYear(endDate) }) : visits}
      </p>
    </div>
  );
}
