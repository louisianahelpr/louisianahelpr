import { useEffect, useId, useState } from "react";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
// A plain Dialog, NOT a confirm — no `role="alertdialog"`. A confirm's
// buttons auto-close it (see MaybeClose in dialog.tsx); this one collects a
// free-text reason first, so its Cancel is wrapped in <DialogClose> and its
// commit closes only after the write. Same Dialog + DialogHero shell as every
// other safety popup
// (ReportDialog, MuteSheet). Owner, 2026-08-25: block and report "have
// different pop up dialog shells? Why??".
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogDestructiveAction,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { blockUser } from "@/lib/userBlocks";
import { isCancelledEntry, readBlockQuote, type SettledJob } from "@/lib/blockQuote";
import { report as reportError } from "@/lib/errorLogger";
// The SAME ladder module the edge function charges from and CancellationDialog
// quotes. Display-only here — the amount that actually moves is recomputed
// server-side — but it has to agree with what the poster is about to be
// charged, so it is read, never restated.
import { computeCancellationFee } from "../../supabase/functions/_shared/cancellationFee";
import { formatPriceExact } from "@/lib/format";
import { BlockBuyerWaitingSales, BlockSellerWaitingNotice, useBlockWaitingSales } from "@/components/declutter/BlockWaitingSales";

/** Who the sheet is about. `muteInstead` is set where a thread exists to mute (the chat), see F428. */
export type BlockTarget = { id: string; name: string; muteInstead?: () => void };

/** JOB-414: what the block does to a job it does NOT cancel, one plain line each (before the tap). */
function quoteLine(s: SettledJob, name: string): string {
  const title = s.title?.trim() || t("msg.blk.aJob");
  if (s.action === "admin_review") return t("msg.blk.qReview", { title });
  if (s.action === "offer_closed") return t(s.poster ? "msg.blk.qOfferPoster" : "msg.blk.qOfferHelpr", { title });
  const strike = s.strike ? ` ${t("msg.blk.qStrike")}` : "";
  if (s.action === "reopened") return t("msg.blk.qReopened", { title }) + strike;
  if (!s.poster) return t("msg.blk.qCrewHelpr", { title }) + strike;
  const fee = Number(s.block_fee ?? 0) || Number(s.fee_owed_by_hand ?? 0);
  return t("msg.blk.qCrewPoster", { name, title }) + (fee > 0 ? ` ${t("msg.blk.qCrewFee", { amount: `$${formatPriceExact(fee)}` })}` : "") + strike;
}

/** The same jobs once the block landed: what happened, one line each. */
function doneLine(s: SettledJob, name: string): string {
  const title = s.title?.trim() || t("msg.blk.aJob");
  if (isCancelledEntry(s)) return t("msg.blk.dCancelled", { title });
  if (s.action === "admin_review") return t("msg.blk.dReview", { title });
  if (s.action === "offer_closed") return t(s.poster ? "msg.blk.dOfferPoster" : "msg.blk.dOfferHelpr", { title });
  if (s.action === "reopened") return t("msg.blk.dReopened", { title });
  return s.poster ? t("msg.blk.dCrewPoster", { name, title }) : t("msg.blk.dCrewHelpr", { title });
}

interface BlockUserDialogProps {
  open: boolean;
  onClose: () => void;
  blockedUserId: string;
  blockedUserName: string;
  /** Called after a successful block so the parent can navigate / refresh. */
  onBlocked?: (cancelledJobIds: string[]) => void;
  /** Optional — surfaces the "Report and block" combo button so the
   *  user can flag the account for the trust team in the same gesture
   *  that protects them from it. Receives no args; the parent owns the
   *  Report dialog open state and routes it through this hook. */
  onReportAndBlock?: () => void;
  /** F428: "Mute instead", the first button in the sheet. Closes the sheet, then opens the mute picker. */
  onMuteInstead?: () => void;
}

export function BlockUserDialog({
  open,
  onClose,
  blockedUserId,
  blockedUserName,
  onBlocked,
  onReportAndBlock,
  onMuteInstead,
}: BlockUserDialogProps) {
  const [reason, setReason] = useState("");
  // Q2682 (audit 1102e row 35): reporting is a choice in the body, not a third footer button. "Just block" sat beside
  // Cancel in the same grey and read as a second Cancel; now the footer is the app's one shape, Cancel | the red commit.
  const [alsoReport, setAlsoReport] = useState(false);
  const reportId = useId();
  const [submitting, setSubmitting] = useState(false);
  const [activeJobCount, setActiveJobCount] = useState<number | null>(null);
  // JOB-422: the shared-job read's state. Block waits for it: blocking cancels shared jobs and can cost money, so the
  // warning must be on screen (or the read known to have found none) before the button is live.
  const [lookup, setLookup] = useState<"loading" | "failed" | "done">("loading");
  const [lookupNonce, setLookupNonce] = useState(0);
  // Estimated total late-cancellation fee across the live shared jobs, and
  // whether the current user is the POSTER on any of them (only the poster
  // pays the fee and takes the reliability strike).
  const [estimatedFee, setEstimatedFee] = useState(0);
  const [isPosterOnAny, setIsPosterOnAny] = useState(false);
  // Q2676: hired on any of them (the blocker is the Helpr): block_user_and_settle treats that like the Helpr cancelling.
  const [isHelprOnAny, setIsHelprOnAny] = useState(false);
  // Q2675 (audit 1102e row 8): the sheet counted "2 active jobs" and never named them. F260i: `late` marks a job whose
  // block costs the poster an amount (it starts within 24 hours), so the sheet can say WHICH job, not "it".
  const [jobs, setJobs] = useState<{ title: string; late: boolean }[]>([]);
  const [lateCount, setLateCount] = useState(0);
  // F260i (whole-app audit 2026-11-10): ten titles were a wall; three show, the rest behind "Show all".
  const [showAllJobs, setShowAllJobs] = useState(false);
  // JOB-414: the shared jobs the block does NOT cancel (work started, a crew spot, an offer nobody accepted yet).
  const [others, setOthers] = useState<SettledJob[]>([]);

  // Look up active jobs between the two users so we can warn the user
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setShowAllJobs(false);
    setLookup("loading");
    setOthers([]);
    const showCancels = (priced: { title: string; fee: number }[]) => {
      setEstimatedFee(priced.reduce((sum, j) => sum + j.fee, 0));
      setLateCount(priced.filter((j) => j.fee > 0).length);
      // Late jobs first, so the three that show are the ones the amount is for.
      setJobs(
        priced
          .filter((j) => j.title)
          .map((j) => ({ title: j.title, late: j.fee > 0 }))
          .sort((a, b) => Number(b.late) - Number(a.late)),
      );
    };
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (!cancelled) setLookup("failed"); return; }
      // JOB-414: the server says what the block will do, from the settle's own rules. The read below it is only for a
      // database that does not have block_quote yet.
      const quote = await readBlockQuote(blockedUserId);
      if (cancelled) return;
      if (quote === "failed") { setLookup("failed"); return; }
      if (quote) {
        const cancels = quote.filter(isCancelledEntry);
        setActiveJobCount(cancels.length);
        setIsPosterOnAny(cancels.some((s) => s.poster));
        setIsHelprOnAny(cancels.some((s) => !s.poster));
        showCancels(cancels.map((s) => ({ title: (s.title ?? "").trim(), fee: Number(s.cancellation_fee ?? 0) })));
        setOthers(quote.filter((s) => !isCancelledEntry(s)));
        setLookup("done");
        return;
      }
      const { data, error } = await supabase
        .from("jobs")
        .select("id, title, budget, date_needed, start_time, customer_id, helper_id, helper_confirmed_at")
        .or(
          `and(customer_id.eq.${user.id},helper_id.eq.${blockedUserId}),and(customer_id.eq.${blockedUserId},helper_id.eq.${user.id})`,
        )
        .in("status", ["accepted", "in_progress", "revision_requested"])
        // Same set block_user_and_settle cancels: finished work is not
        // cancelled by a block, so it is neither counted nor charged a fee.
        .is("helper_completed_at", null);
      if (error) {
        // A swallowed error here would set the count to 0 and hide the
        // "active jobs will be cancelled" warning — leave it unknown
        // (null) instead of implying it's safe to block.
        reportError(error, { severity: "warning", tags: { source: "BlockUserDialog.activeJobLookup" } });
        if (!cancelled) setLookup("failed");
        return;
      }
      if (cancelled) return;
      const rows = data ?? [];
      setActiveJobCount(rows.length);
      setIsPosterOnAny(rows.some((r) => r.customer_id === user.id));
      setIsHelprOnAny(rows.some((r) => r.helper_id === user.id));
      // Q236(c) (owner, 2026-09-27): NO fee on an offer the Helpr never
      // accepted. block_user_and_settle prices each job on commitment
      // (helper_confirmed_at) and its start time; this quote used to price
      // any assigned Helpr at midnight of the day, so it promised a fee the
      // server never charges. computeCancellationFee is the server's own rule.
      // Only the poster pays, so a job where the blocker is the Helpr costs 0.
      const priced = rows.map((r) => ({
        title: (r.title ?? "").trim(),
        fee:
          r.customer_id !== user.id
            ? 0
            : computeCancellationFee({
                budget: r.budget == null ? null : Number(r.budget),
                date_needed: r.date_needed,
                start_time: r.start_time ?? null,
                cancelled_at: null,
                helper_id: r.helper_id,
                helper_confirmed_at: r.helper_confirmed_at ?? null,
              }),
      }));
      showCancels(priced);
      setLookup("done");
    })();
    return () => {
      cancelled = true;
    };
  }, [open, blockedUserId, lookupNonce]);

  // Resolves `true` only when the block landed — t("msg.blk.blockReport") keys
  // off this so a failed block never proceeds into the report flow.
  const handleBlock = async (): Promise<boolean> => {
    setSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast.error(t("msg.blk.signIn"));
        return false;
      }
      const result = await blockUser(user.id, blockedUserId, reason.trim() || undefined);
      if (!result.ok) {
        toast.error(result.error || t("msg.blk.failed"));
        return false;
      }

      // The per-job notification is sent by block_user_and_settle, inside the
      // same transaction that cancels the job — so it says the real fee and
      // cannot be lost if this tab closes mid-gesture.

      // JOB-414: a line per shared job, so "wasn't cancelled because work had started" is said, never left to be found.
      if ((result.settled?.length ?? 0) > 0) {
        toast(t("msg.blk.done", { name: blockedUserName }), {
          description: (
            <>
              {result.settled.map((s) => (
                <span key={`${s.job_id}-${s.action ?? ""}`} className="block">{doneLine(s, blockedUserName)}</span>
              ))}
            </>
          ),
          duration: 10_000,
        });
      }

      onBlocked?.(result.cancelledJobIds);
      onClose();
      setReason("");
      setAlsoReport(false);
      return true;
    } finally {
      setSubmitting(false);
    }
  };

  const hasJobs = activeJobCount !== null && activeJobCount > 0;
  // DEC-501: the Declutter sales waiting at checkout between you (one read, shown in two places below).
  const waitingSales = useBlockWaitingSales(open, blockedUserId);
  const lateTitle = jobs.find((j) => j.late)?.title;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submitting && onClose()}>
      <DialogContent>
        <DialogHero
          title={t("msg.blk.title", { name: blockedUserName })}
        />
        <div className="space-y-3 mt-2">
              <DialogBody>
                {lookup === "loading" && (
                  <div data-testid="block-lookup-loading" aria-hidden className="mb-3 h-5 w-3/4 rounded-ds-sm bg-muted animate-pulse" />
                )}
                {lookup === "failed" && (
                  <div role="alert" data-testid="block-lookup-failed" className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
                    <p className="font-sans font-semibold text-ds-14 text-foreground">{t("msg.blk.lookupFailed", { name: blockedUserName.replace(/[.!?]+$/, "") })}</p>
                    <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setLookupNonce((n) => n + 1)}>
                      {t("msg.blk.tryAgain")}
                    </Button>
                  </div>
                )}
                {hasJobs && (
                  // F260i (whole-app audit 2026-11-10): the summary comes FIRST, in one short line: how many jobs, the
                  // amount, the strike. Before, the strike sat at the bottom of a 10-title wall. Q2675 + Q2676 (lead
                  // 11-02, migration 20261102131745): a poster's block is a strike only inside 24 hours of the start;
                  // a hired Helpr's block costs the poster nothing and is the Helpr's strike only inside 24 hours.
                  // "The Helpr's time", never "your Helpr's" (F428). Plain words; only the money is rust (audit #51).
                  // Design audit area 09 M13: the cost and the strike sit in a warn notice at the top, at 15px (they were
                  // 13px body text above the bullets). Display only: the words and the numbers are unchanged.
                  <div role="alert" data-block-cost-notice="" className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
                  <p className="not-italic font-sans font-semibold text-ds-15 leading-snug text-foreground">
                    {/* JOB-415: a hired Helpr's block takes them off the job and it goes back to the poster; nothing is cancelled. */}
                    {isHelprOnAny && !isPosterOnAny
                      ? (activeJobCount === 1 ? t("msg.blk.takesOff1", { name: blockedUserName }) : t("msg.blk.takesOffN", { name: blockedUserName, n: activeJobCount ?? 0 }))
                      : (activeJobCount === 1 ? t("msg.blk.cancels1", { name: blockedUserName }) : t("msg.blk.cancelsN", { name: blockedUserName, n: activeJobCount ?? 0 }))}
                    {isPosterOnAny && (estimatedFee > 0 ? (
                      <>
                        {" "}{t("msg.blk.pay1")}{" "}
                        <span className="tabular-nums" style={{ color: "hsl(var(--sienna-ink))" }}>${formatPriceExact(estimatedFee)}</span> {t("msg.blk.pay2")}
                      </>
                    ) : (
                      <> {t("msg.blk.noFee")}</>
                    ))}
                    {isHelprOnAny && (
                      <> {t("msg.blk.hiredStrike")}</>
                    )}
                  </p>
                  </div>
                )}
                {others.length > 0 && (
                  <div role="alert" data-block-other-jobs="" className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
                    <ul className="space-y-1 font-sans text-ds-15 leading-snug text-foreground">
                      {others.map((s) => <li key={`${s.job_id}-${s.action}`}>{quoteLine(s, blockedUserName)}</li>)}
                    </ul>
                  </div>
                )}
                {/* DEC-501 review: a seller's waiting sale is a strike, so it reads in the amber notice too. */}
                <BlockSellerWaitingNotice rows={waitingSales} otherName={blockedUserName} />
                <ul className="space-y-1 list-disc pl-5">
                <li>{t("msg.blk.li1")}</li>
                {/* Q2676 (audit 1102e row 9): both seats, never only the poster's ("apply to your jobs"). */}
                <li>{t("msg.blk.li2")}</li>
                <li>{t("msg.blk.li3")}</li>
                {/* Owner 11-11 (F359h): what a block does to Declutter, as the server does it (migration 20261111195156
                    closes the open offers and trade offers between you; a paid order is not touched). */}
                <li data-block-declutter="">{t("msg.blk.li4")}</li>
                {/* FTUD-197: listings are hidden both ways (20261102022901) and neither can buy from the other. */}
                <li data-block-listings="">{t("msg.blk.li5")}</li>
                {/* DEC-501: each sale you are buying that waits at checkout comes out of your cart, no strike. */}
                <BlockBuyerWaitingSales rows={waitingSales} />
                {hasJobs && jobs.length > 0 && (
                  // F428: the titles are a nested list, never a run-on. F260i: three show, late ones first and marked.
                  <li>
                    {t("msg.blk.jobsCancelled")}
                    <ul className="list-[circle] pl-5" aria-label={t("msg.blk.jobsAria")}>
                      {(showAllJobs ? jobs : jobs.slice(0, 3)).map((j, i) => (
                        <li key={i}>&ldquo;{j.title}&rdquo;{j.late && <> {t("msg.blk.late")}</>}</li>
                      ))}
                    </ul>
                    {!showAllJobs && jobs.length > 3 && (
                      <Button type="button" variant="ghost" size="sm" className="-ml-2 mt-1" onClick={() => setShowAllJobs(true)}>
                        {t("msg.blk.showAll", { n: jobs.length })}
                      </Button>
                    )}
                  </li>
                )}
                {hasJobs && isPosterOnAny && lateCount > 0 && (
                  // F260i: say WHICH job the amount is for; "(it starts within 24 hours)" never named one.
                  <li>
                    {lateCount === 1 && lateTitle ? (
                      <>{t("msg.blk.coversOne", { title: lateTitle })}</>
                    ) : (
                      <>{lateCount === 1 ? t("msg.blk.covers1") : t("msg.blk.coversN", { n: lateCount })}</>
                    )}{" "}{t("msg.blk.restBack")}
                  </li>
                )}
                </ul>
              </DialogBody>
              {/* F428: the quiet way out comes first. A person who only wants silence should never have to read past
                  the red Block to find it. Shown only where a thread exists to mute (the chat; not a profile). */}
              {onMuteInstead && (
                <Button type="button" variant="outline" size="sm" className="w-full" disabled={submitting}
                  onClick={() => { onClose(); onMuteInstead(); }}>
                  {t("msg.blk.mute")}
                </Button>
              )}
              <div className="space-y-1.5">
                <label className="text-ds-13 font-sans font-medium text-muted-foreground block">
                  {t("msg.blk.reason")}
                </label>
                <Textarea
                  aria-label={t("msg.blk.reasonAria")}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  className="rounded-ds-md bg-background/60 border-border/60 focus-visible:bg-background focus-visible:border-primary/40 font-sans text-ds-14"
                />
              </div>
              {onReportAndBlock && (
                <label htmlFor={reportId} className="flex min-h-11 items-start gap-3 cursor-pointer">
                  {/* Audit 11-21 (L27): named by its own words as well as the wrapping label, for readers that miss the
                      label-for on a button-based checkbox; the whole row (min-h-11) is the tap target. */}
                  <Checkbox
                    id={reportId}
                    aria-labelledby={`${reportId}-text`}
                    checked={alsoReport}
                    onCheckedChange={(v) => setAlsoReport(v === true)}
                    disabled={submitting}
                    className="mt-0.5"
                  />
                  <span id={`${reportId}-text`} className="text-ds-14 font-sans text-foreground">
                    {t("msg.blk.alsoReport", { name: blockedUserName })}
                  </span>
                </label>
              )}
            </div>
        {/* THE SHARED FOOTER, with the canonical DOM order.
            `DialogFooter` is `flex-col-reverse` on phones and a right-aligned
            `flex-row` from `sm` up, so DOM order [dismiss … primary] renders
            as primary-on-top / dismiss-at-the-bottom on a phone and
            dismiss-left / primary-right on a desktop — the same reading order
            both ways. This footer had `!flex-col sm:!items-stretch
            sm:!space-x-0`, which forced a full-width stack at EVERY width and,
            being `flex-col` rather than `-reverse`, left the primary in the
            MIDDLE of the stack.

            Both buttons are shared variants (Q2682 dropped the third, "Just
            block", for the "Also report" box above). */}
        <DialogFooter>
          {/* JOB-448: "Cancel" beside words about cancelling jobs read as a way to cancel them. */}
          <DialogClose asChild>
            <DialogSecondaryAction disabled={submitting}>{t("msg.blk.dontBlock")}</DialogSecondaryAction>
          </DialogClose>
          {/* ONE COMMIT (Q2682). Blocking is punitive and the blocker cannot undo it from this screen, so it takes the
              same `destructive` red as "Confirm No-Show". With "Also report" ticked the same button blocks, then opens
              the report (a failed block never proceeds into the report flow). */}
          <DialogDestructiveAction
            onClick={async (e) => {
              e.preventDefault();
              const report = alsoReport && !!onReportAndBlock;
              const blocked = await handleBlock();
              if (blocked && report) onReportAndBlock();
            }}
            disabled={submitting || lookup !== "done"}
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                {t("msg.blk.blocking")}
              </>
            ) : alsoReport && onReportAndBlock ? (
              t("msg.blk.blockReport")
            ) : (
              t("msg.blk.block")
            )}
          </DialogDestructiveAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
