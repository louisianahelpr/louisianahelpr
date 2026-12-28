/**
 * FTU-0282 (fix queue 12-03 Q3-20): after paying, a first-time poster was told "Your job is live" and nothing about
 * what comes next: that they hear when someone applies, how to pick, how many Helprs were alerted, or what happens
 * to their money if nobody is hired. This is the short "What happens next" list under the receipt (PaymentSuccess,
 * held and still open only), split out so PaymentSuccess stays under its size line.
 *
 * Line 3 follows the money state, never promising "you pay nothing" on a job that was charged:
 *  - card only held now (cardHold, not scheduled): the hold is released;
 *  - card saved, held later (cardHold.scheduled): never charged;
 *  - charged (bank, escrow, gift): NO_HIRE_REFUND, the one wording Help and Receipts use.
 * "Sent to N Helprs" shows only when get_job_match_reach answers a number above 0 (it refuses when job_reach is
 * off, and then nothing is said about reach).
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useJobReachNear } from "@/hooks/useJobReachNear";
import type { CardHoldLine } from "@/lib/cardHoldRead";
import { NO_HIRE_REFUND } from "@/lib/refundWords";
import "@/lib/i18n/enPostJob";
import { t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

/** How many Helprs the new-job alerts already reached, or null when not known (off, failed, not a number). */
function useReach(jobId: string | null): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!jobId) return;
    let live = true;
    void Promise.resolve(supabase.rpc("get_job_match_reach", { p_job_id: jobId }))
      .then((res) => { if (live && !res?.error && typeof res?.data === "number") setN(res.data); })
      .catch(() => { /* Reach is a nice-to-have: unknown says nothing, never a guess. */ });
    return () => { live = false; };
  }, [jobId]);
  return n;
}

/** The job's applicant count, or null until known (and on any failure, so the button keeps its usual words). */
export function usePostedJobApplicants(jobId: string | null, enabled: boolean): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!jobId || !enabled) return;
    let live = true;
    void Promise.resolve(supabase.from("applications").select("id", { count: "exact", head: true }).eq("job_id", jobId))
      .then((res) => { if (live && res && !res.error && typeof res.count === "number") setN(res.count); })
      .catch(() => { /* Unknown keeps "View applicants": a wrong "See your job" is no worse, so no report. */ });
    return () => { live = false; };
  }, [jobId, enabled]);
  return n;
}

export function noHireLine(cardHold: CardHoldLine | null): string {
  if (cardHold && !cardHold.scheduled) return t("postJob.ret.nextHoldReleased");
  if (cardHold?.scheduled) return t("postJob.ret.nextNeverCharged");
  return wordInLang("pd.noHire", NO_HIRE_REFUND);
}

export function PaymentWhatsNext({ jobId, cardHold }: { jobId: string | null; cardHold: CardHoldLine | null }) {
  const reach = useReach(jobId);
  const near = useJobReachNear(jobId, reach);
  const lines = [t("postJob.ret.nextApply"), t("postJob.ret.nextChoose"), noHireLine(cardHold)];
  return (
    <div className="text-left space-y-1.5" data-payment-whats-next="">
      <p className="text-ds-13 font-sans font-semibold text-foreground">{t("postJob.ret.nextTitle")}</p>
      {reach !== null && reach > 0 && (
        <p className="text-ds-12 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-payment-reach="">
          {reach === 1 ? t("postJob.ret.nextReachOne") : near !== null ? t("postJob.ret.nextReachNear", { n: reach, near }) : t("postJob.ret.nextReach", { n: reach })}
        </p>
      )}
      <ol className="list-decimal pl-5 space-y-1 text-ds-12 font-sans leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ol>
    </div>
  );
}
