import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ackBackoutNotice, type BackoutNotice } from "@/lib/backoutNotices";
import { backoutBannerText, jobReopenState, windowDaysLeftThrough, type JobReopenState } from "@/lib/backoutBannerText";
import { userFacingError } from "@/lib/userFacingError";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
import { pickNewDateLine } from "@/lib/pickNewDate";
import { hasJobStarted } from "@/lib/dateUtils";

/**
 * THE RED BANNER (owner, 2026-10-08, Q1575: "the other person needs to be very
 * aware so they don't show up or expect someone"). On the card, collapsed and
 * expanded, until Got It; the card stays in Needs You until then.
 */
export function BackoutBanner({ job, waiting }: {
  job: object | null | undefined;
  /** Applicants the poster can still hire (JOBS-12: a back-out puts back everyone closed by the hire). Left out where it isn't known. */
  waiting?: number;
}) {
  const j = job as { backout_notice?: BackoutNotice; payment_status?: string | null; no_show_reported_at?: string | null; parent_job_id?: string | null; date_needed?: string | null; start_time?: string | null; date_window_end?: string | null } | null;
  const notice = j?.backout_notice;
  return notice ? <BackoutBannerBody notice={notice} moneyHeld={j?.payment_status === "escrow"} fullRefund={!!j?.no_show_reported_at} visit={!!j?.parent_job_id} waiting={waiting} state={j ? jobReopenState(j) : "open"} daysThrough={j ? windowDaysLeftThrough(j) : null} newDateLine={j && hasJobStarted(j.date_needed, j.start_time) ? pickNewDateLine(j) : null} /> : null;
}

/**
 * Board 144 (copy only): when the Helpr cancels a paid job, say where the
 * money is. The helper_cancelled notice is written by the record_backout_notice
 * trigger on a reopen of a confirmed job the poster did not make (helper_cancel_booking,
 * helper_abort_job, settle_one_off_jobs_for_banned_account, a Helpr's
 * block_user_and_settle; A2-B15), and every one of those leaves payment_status alone
 * (lh-money-escrow review, 2026-10-21). Shown only while the job's payment
 * really is held (`escrow`), read live from the job.
 */
export function backoutMoneyLine(kind: BackoutNotice["backout_kind"], moneyHeld: boolean, fullRefund = false, newDateLine: string | null = null): string | null {
  if (kind !== "helper_cancelled" || !moneyHeld) return null;
  // JOB-408 (owner Q6 A): a Helpr who walked away after the start leaves the no-show marker (helper_abort_job), and
  // a job cancelled with nobody new hired is then refunded in full (void-cancelled-payments).
  // JOB-417: while the 24 hours to pick a new date run, the line says until when.
  if (fullRefund && newDateLine) return newDateLine;
  return fullRefund
    ? wordInLang("jw.bo.moneyFull", "If you don't hire someone else, the job is cancelled and you get every cent back, fees included.")
    : wordInLang("jw.bo.moneyHeld", "Your payment stays held for whoever you hire next, or cancel for a refund.");
}

function BackoutBannerBody({ notice, moneyHeld, fullRefund, visit, waiting, state, daysThrough, newDateLine }: { notice: BackoutNotice; moneyHeld: boolean; fullRefund: boolean; visit: boolean; waiting: number | undefined; state: JobReopenState; daysThrough: string | null; newDateLine: string | null }) {
  const moneyLine = backoutMoneyLine(notice.backout_kind, moneyHeld, fullRefund, newDateLine);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  return (
    <div
      role="alert"
      data-backout-banner
      onClick={(e) => e.stopPropagation()}
      className="mx-3 mt-3 flex items-center gap-2 rounded-ds-md px-3 py-2"
      style={{ background: "hsl(var(--destructive) / 0.12)", border: "1px solid hsl(var(--destructive) / 0.45)" }}
    >
      <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: "hsl(var(--destructive-ink))" }} aria-hidden />
      <p className="flex-1 min-w-0 text-ds-12 font-semibold" style={{ color: "hsl(var(--destructive-ink))" }}>
        {backoutBannerText(notice, visit, state, !!newDateLine && moneyLine === newDateLine, { waiting, daysThrough })}
        {moneyLine ? (
          <span className="block mt-0.5 font-medium" style={{ color: "hsl(var(--accent-ink))" }}>{moneyLine}</span>
        ) : null}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        className="shrink-0"
        onClick={async () => {
          setBusy(true);
          try {
            await ackBackoutNotice(notice.id);
            await queryClient.invalidateQueries({ queryKey: ["activity"] });
          } catch (err) {
            toast.error(userFacingError(err, wordInLang("jw.bo.clearFailed", "Couldn’t clear that. Try again.")));
          } finally {
            setBusy(false);
          }
        }}
      >
        {wordInLang("jw.bo.gotIt", "Got it")}
      </Button>
    </div>
  );
}
