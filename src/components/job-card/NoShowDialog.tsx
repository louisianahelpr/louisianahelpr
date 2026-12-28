import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogDestructiveAction,
} from "@/components/ui/dialog";
// The consequence this dialog promises is stated ONCE, next to the ladder the
// RPC actually runs (report_helper_no_show → apply_consequence_ladder). This
// bullet used to hard-code "a permanent ban (2nd offense)", which was true of
// the old bespoke ladder and became false the moment migration 20260831183302
// moved the top rung to a reversible 7-day restriction pending admin review.
import { NO_SHOW_LADDER_SENTENCE } from "@/lib/reliabilityLadder";
import { noShowOpensAt, noShowOpensLine } from "@/lib/noShowOpens";
import { fetchPosterCancelQuote } from "@/lib/posterCancelQuote";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
import { formatPriceExact } from "@/lib/format";

/** The job the sheet is about: its date and start decide when a report opens (F284). */
export interface NoShowJob {
  id: string;
  date_needed?: string | null;
  start_time?: string | null;
  helper_id?: string | null;
  parent_job_id?: string | null;
}

export interface NoShowDialogProps {
  jobId: string | null;
  /** The job behind `jobId`, when the page has it. Missing: Confirm stays as before (the server still decides). */
  job?: NoShowJob | null;
  /** The Helpr's display name ("Bea T."), for "<name> gets a strike". */
  helperName?: string | null;
  onClose: () => void;
  onConfirm: (jobId: string) => void;
  reporting: boolean;
}

/** Re-renders when the report opens, so Confirm turns on without reopening the sheet. */
function useOpensAt(opensAtMs: number | null, active: boolean): boolean {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || opensAtMs === null || now >= opensAtMs) return;
    const t = setTimeout(() => setNow(Date.now()), Math.min(opensAtMs - now + 50, 60_000));
    return () => clearTimeout(t);
  }, [active, opensAtMs, now]);
  return opensAtMs === null || now >= opensAtMs;
}

/**
 * F272 (owner 11-11): the sheet states the money plainly, and only what the server sends.
 * report_helper_no_show refunds nothing itself: it reopens the job. If the poster picks no new date and nobody new is
 * hired, the job is cancelled (auto-expire-jobs, once its day is past) and void-cancelled-payments refunds it IN FULL,
 * card fee and setup fee included (owner 11-11 ~2:50 PM; noShowFullRefund there). The amount is the server's own
 * quote of that refund (create-payment cancel_quote, asNoShow); with no quote, no number is shown.
 *
 * JOB-417 (owner 2026-12-22): a one-time job waits 24 hours for the new date. A series visit has none to pick, so
 * JWO-22 (12-28) its sheet never asks for one: the visit closes at the end of its day and the others carry on.
 */
export function noShowRefundLine(backCents: number | null, visit = false): string {
  if (backCents !== null && backCents > 0) {
    const amount = `$${formatPriceExact(backCents / 100)}`;
    if (!visit) return wordInLang("jw.ns.refundAmount24", `If you don't pick a new date within 24 hours, you get a full refund of ${amount}.`, { amount });
    return wordInLang("jw.ns.refundAmount", `This visit closes when the day is over, and you get a full refund of ${amount} for it.`, { amount });
  }
  if (!visit) return wordInLang("jw.ns.refund24", "If you don't pick a new date within 24 hours, you get a full refund.");
  return wordInLang("jw.ns.refund", "This visit closes when the day is over, and you get a full refund for it.");
}

function useNoShowRefundCents(jobId: string | null): number | null {
  const [cents, setCents] = useState<number | null>(null);
  useEffect(() => {
    setCents(null);
    if (!jobId) return;
    let alive = true;
    void fetchPosterCancelQuote(jobId, { asNoShow: true }).then((q) => {
      if (alive) setCents(typeof q?.back_to_you_cents === "number" ? q.back_to_you_cents : null);
    });
    return () => { alive = false; };
  }, [jobId]);
  return cents;
}

export function NoShowDialog({ jobId, job, helperName, onClose, onConfirm, reporting }: NoShowDialogProps) {
  const known = !!job && job.id === jobId;
  const opensAt = known ? noShowOpensAt(job.date_needed, job.start_time) : null;
  // F284: report_helper_no_show refuses until 30 minutes after the start (20261111202421); the sheet says when
  // it opens and keeps Confirm off until then.
  const open = useOpensAt(opensAt ? opensAt.getTime() : null, !!jobId);
  const waitLine = known && !open ? noShowOpensLine(job.date_needed, job.start_time) : null;
  const refundCents = useNoShowRefundCents(jobId);
  // JOB-630: the first name, as every other line on the job uses ("Bea", never "Bea T.").
  const who = helperName?.trim().split(/\s+/)[0] || "The Helpr";
  const named = who !== "The Helpr";
  const visit = !!job?.parent_job_id;

  return (
    <Dialog open={!!jobId} onOpenChange={onClose}>
      <DialogContent>
        <DialogHero title={wordInLang("jw.ns.title", "Report no-show")} />
        {/* THE HOUSE VOICE, not shadcn's grey default: the serif italic every
            other popup uses. A serif-italic bulleted consequence list is not
            new here: BlockUserDialog renders its effects list the same way. */}
        <DialogBody>
          {waitLine && <p data-testid="no-show-opens-line"><strong>{waitLine}</strong></p>}
          {/* Audit 11-21 (G16): the sheet told the poster to pick a new date but offered no way to; the date is picked
              AFTER the report, on the reopened job. Say that plainly, and fold the strike policy behind one line.
              JOB-630: what reporting does comes first, so the refund line's "pick a new date" already makes sense. */}
          <p data-testid="no-show-next">{visit
            ? named
              ? wordInLang("jw.ns.nextVisit", `Reporting takes ${who} off this visit. Your other visits stay as they are.`, { name: who })
              : wordInLang("jw.ns.nextVisitPlain", "Reporting takes them off this visit. Your other visits stay as they are.")
            : named
            ? wordInLang("jw.ns.nextName", `Reporting takes ${who} off your job. Next, pick a new date so Helprs can see it again, or cancel and get your money back.`, { name: who })
            : wordInLang("jw.ns.next", "Reporting takes them off your job. Next, pick a new date so Helprs can see it again, or cancel and get your money back.")}</p>
          <p data-testid="no-show-outcome">{noShowRefundLine(refundCents, visit)} {named ? wordInLang("jw.ns.strikeName", `${who} gets a strike.`, { name: who }) : wordInLang("jw.ns.strike", "The Helpr gets a strike.")}</p>
          <details className="text-ds-13">
            <summary className="cursor-pointer min-h-11 py-2 font-semibold text-foreground">{wordInLang("jw.ns.howStrikes", "How strikes work")}</summary>
            {/* JOB-630: the shared fragment is written mid-sentence (CommunitySection), so it is made a sentence here. */}
            <p data-testid="no-show-ladder">{NO_SHOW_LADDER_SENTENCE.charAt(0).toUpperCase() + NO_SHOW_LADDER_SENTENCE.slice(1)}.</p>
          </details>
        </DialogBody>
        <DialogFooter>
          {/* JOB-448: "Cancel" beside a sheet about cancelling read as cancelling the job. */}
          <DialogSecondaryAction onClick={onClose}>{wordInLang("jw.ns.notNow", "Not now")}</DialogSecondaryAction>
          <DialogDestructiveAction onClick={() => jobId && onConfirm(jobId)} disabled={reporting || !open}>
            {reporting ? wordInLang("jw.ns.reporting", "Reporting…") : wordInLang("jw.ns.confirm", "Confirm no-show")}
          </DialogDestructiveAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
