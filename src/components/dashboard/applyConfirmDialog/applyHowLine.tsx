import { useContext } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { wordInLang } from "@/lib/i18n/inLang";
import { queryKeys } from "@/lib/queryKeys";
import type { DashboardContextSlice } from "@/pages/home/dashboardTypes";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";

/**
 * FTU-0349 (fix queue 1203 Q3-32): applying is free, and what happens after. One sentence, shared by the Browse strip
 * and the apply step, with the payout days read from STANDARD_PAYOUT_DAYS_AFTER_APPROVAL so the promise cannot drift
 * from the payout timing.
 */
export function applyHowSentence(): string {
  const days = STANDARD_PAYOUT_DAYS_AFTER_APPROVAL;
  return wordInLang(
    "jh.browseIntro.howDays",
    `Apply free. If you're picked, you accept the offer, do the job, and get paid ${days} days after the job is approved.`,
    { days },
  );
}

/**
 * The apply step's copy of that sentence, for a member who has never applied (the dashboard context's appliedJobIds
 * is loaded and empty). The Browse strip can be hidden; this one is on the apply path itself. Unknown (no context
 * read yet, or no query client) shows nothing rather than guessing.
 */
export function ApplyFirstTimeHow({ userId }: { userId: string | null }) {
  const qc = useContext(QueryClientContext);
  if (!userId || !qc) return null;
  const ctx = qc.getQueryData<DashboardContextSlice>(queryKeys.dashboard.context(userId));
  if (!ctx?.appliedJobIds || ctx.appliedJobIds.size > 0) return null;
  return (
    <p className="pt-2 font-sans text-ds-13 text-muted-foreground" data-apply-how-first="">
      {applyHowSentence()}
    </p>
  );
}
