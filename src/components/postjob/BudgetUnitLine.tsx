import { formatPriceExact } from "@/lib/format";
import { crewSmallestShare } from "@/components/postjob/crewSmallestShare";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

/**
 * What the Budget step's number buys (fix queue 12-03 Q3-27, JOB-060 / FTU-0272). Owner 11-20 put When & where before
 * Budget, so the series total and the crew split there showed only once a price existed, which it never did on a first
 * pass. A poster who set up mowing Mon + Thu for 4 weeks and typed $160 thought it was the total and agreed to 8 visits.
 * Said live under the number: per visit (Repeats), for the whole crew (Group), or for the whole job.
 * The crew share is the server's own split (crewSmallestShare: the smallest of the frozen shares).
 */
export function BudgetUnitLine({
  budget,
  isRecurring = false,
  visitCount = 0,
  isGroupJob = false,
  helpersNeeded = 0,
  taxed = false,
}: {
  budget: number;
  isRecurring?: boolean;
  visitCount?: number;
  isGroupJob?: boolean;
  helpersNeeded?: number;
  /** The work carries sales tax (isLaborTaxable): the one thing a visit is charged on top of its price (MOQ-13). */
  taxed?: boolean;
}) {
  const { t } = useLanguage();
  let line: string;
  if (isRecurring) {
    line = budget > 0 && visitCount >= 2
      ? t(taxed ? "postJob.f.unitVisitsPaidEachTax" : "postJob.f.unitVisitsPaidEach", { n: visitCount, price: formatPriceExact(budget), total: formatPriceExact(budget * visitCount) })
      : t("postJob.f.unitVisitsEmpty");
  } else if (isGroupJob) {
    const n = helpersNeeded >= 2 ? helpersNeeded : 2;
    line = budget > 0
      ? t("postJob.f.unitCrew", { n, share: formatPriceExact(crewSmallestShare(budget, n)) })
      : t("postJob.f.unitCrewEmpty");
  } else {
    line = t("postJob.f.unitOnce");
  }
  return (
    <p className="text-center text-ds-12 leading-snug text-muted-foreground" data-budget-unit aria-live="polite">
      {line}
    </p>
  );
}

/** The Budget step's question for this kind of job (JOB-060): per visit, for the whole crew, or plain. */
export function budgetQuestionKey(isRecurring: boolean, isGroupJob: boolean): MsgKey {
  return isRecurring ? "postJob.priceQVisit" : isGroupJob ? "postJob.priceQCrew" : "postJob.priceQ";
}
