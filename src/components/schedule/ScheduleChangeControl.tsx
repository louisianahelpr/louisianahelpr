import { useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { formatJobDate } from "@/lib/dateUtils";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { hapticError } from "@/lib/haptics";
import { userFacingError } from "@/lib/userFacingError";
import { queryKeys } from "@/lib/queryKeys";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import "@/lib/i18n/enJobsHelpr";
import { fetchPendingScheduleChange, requestScheduleChange, respondScheduleChange, withdrawScheduleChange } from "@/lib/scheduleChange";
import { askChangeDescription, askedByMeLine, clashWarning, type ScheduleViewer } from "./scheduleChangeCopy";

const when = (date: string, time: string | null) =>
  `${formatJobDate(date)}${time ? `${wordInLang("jh.ap.at", " at ")}${jobStartTimeLabel(time) ?? time.slice(0, 5)}` : ""}`;

/**
 * Change the date or time of a booked one-time job, by request (owner
 * decision Q407 (8)). Either party asks; the OTHER one accepts or declines;
 * nothing moves until it is accepted; a request unanswered by the original
 * start expires. The same control on both parties' cards: a person, not a role.
 */
/** The job's open date-change request, shared by every reader of it (one cache key). */
export function usePendingScheduleChange(jobId: string, enabled = true) {
  return useQuery({
    queryKey: ["schedule-change", jobId],
    enabled,
    staleTime: 30_000,
    queryFn: () => fetchPendingScheduleChange(jobId),
  });
}

/**
 * Why a request could not be applied (owner, 2026-10-08: an accept 19 s after
 * the new time started said only "expired"). The other person is told too.
 */
export function expiredMessage(status: string): string {
  if (status === "expired:new_time_passed") return wordInLang("jw.sc.expNew", "That new time had already started, so it couldn't be applied. The job keeps its original date and time, and they've been told.");
  if (status === "expired:job_started") return wordInLang("jw.sc.expStarted", "The job's original start arrived before this was answered, so nothing changed. They've been told.");
  if (status === "expired:job_changed") return wordInLang("jw.sc.expChanged", "The job changed after they asked, so nothing changed. They've been told.");
  if (status === "expired:come_back_lapsed") return wordInLang("jw.sc.expComeBack", "That offer to come back wasn't accepted in time, so our team will decide the refund. They've been told.");
  return wordInLang("jw.sc.expired", "That request has expired, so nothing changed.");
}

/** Re-read the request and both activity lists after a change to it. */
function useSettleScheduleChange(jobId: string, userId: string) {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["schedule-change", jobId] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.activity.posted(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.activity.applied(userId) }),
      // The job page shows the date too, and the answer can be given there (W-RESCHED).
      queryClient.invalidateQueries({ queryKey: [...queryKeys.jobs.all, "page", jobId] }),
    ]);
  };
}

export function useScheduleChangeAct(jobId: string, userId: string) {
  const [busy, setBusy] = useState(false);
  const settle = useSettleScheduleChange(jobId, userId);
  // A string is a success; { warn } is an answer that changed nothing (expired,
  // clash), shown as a warning so it never reads as done.
  const act = async (fn: () => Promise<string | { warn: string }>) => {
    setBusy(true);
    try {
      const out = await fn();
      if (typeof out === "string") toast(out);
      else toast.warning(out.warn, { duration: 10_000 });
      await settle();
    } catch (err) {
      hapticError();
      toast.error(userFacingError(err, wordInLang("jw.sc.failed", "Couldn’t update the date change. Check your connection and try again.")));
    } finally {
      setBusy(false);
    }
  };
  return { busy, act };
}

/**
 * The "new date or time" form, on its own so a card can open it from a button
 * in its action row (owner, 2026-10-07, Q1399: on the poster's card the ask
 * is a button left of Message) as well as from the link below.
 */
export function ScheduleChangeAskDialog({
  open,
  onOpenChange,
  jobId,
  jobTitle,
  userId,
  dateNeeded,
  startTime,
  viewer,
  otherFirst,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobId: string;
  jobTitle: string | null;
  userId: string;
  dateNeeded: string;
  startTime: string | null;
  /** JOB-618: who reads it, so the Helpr is told to keep confirming the current time. */
  viewer?: ScheduleViewer;
  /** JOB-618: the other person's first name, or null when it is not loaded. */
  otherFirst?: string | null;
}) {
  const [date, setDate] = useState(dateNeeded);
  const [time, setTime] = useState((startTime ?? "").slice(0, 5));
  const { busy, act } = useScheduleChangeAct(jobId, userId);
  // The form opens on the job's own date and time; sending that unchanged is
  // refused by the RPC (schedule_change_same), so the button waits for a
  // change instead of offering a press that can only fail (press run
  // 36297439015, Q772).
  const unchanged = date === dateNeeded && time === (startTime ?? "").slice(0, 5);
  return (
      <BrandConfirmDialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) onOpenChange(next);
        }}
        title={jobTitle ? wordInLang("jw.sc.dlgTitle", `New date or time for "${jobTitle}"`, { title: jobTitle }) : wordInLang("jw.sc.dlgTitleAnon", "New date or time for this job")}
        description={askChangeDescription(viewer, otherFirst, when(dateNeeded, startTime))}
        primaryLabel={busy ? wordInLang("jw.sending", "Sending…") : wordInLang("jw.sc.send", "Send request")}
        primaryDisabled={busy || !date || unchanged}
        onPrimary={(e) => {
          e.preventDefault();
          void act(async () => {
            await requestScheduleChange(jobId, date, time ? `${time}:00` : null);
            onOpenChange(false);
            return wordInLang("jw.sc.sent", "Request sent. Nothing changes unless they accept.");
          });
        }}
        secondaryLabel={wordInLang("jw.sc.cancel", "Cancel")}
      >
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3">
          <label className="min-w-0 space-y-1 text-ds-12 text-foreground">
            <span className="block font-semibold">{wordInLang("jw.sc.date", "Date")}</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              // min-w-0 + no native appearance: iOS gives date/time fields an
              // intrinsic width wider than half a phone dialog, so the pair
              // overlapped and ran off the edge (owner, iPhone, 2026-10-08).
              // With no native appearance iOS also pins the value to the top
              // of the 44px box and centres it, ignoring text-left on the
              // input: py-2.5 centres it vertically and the
              // ::-webkit-date-and-time-value rule lines it up left
              // (measured on the iOS 26.5 simulator, 2026-10-11, Q1548).
              className="block w-full min-w-0 appearance-none min-h-[44px] rounded-ds-md border border-border px-3 py-2.5 bg-background text-left [&::-webkit-date-and-time-value]:text-left"
            />
          </label>
          <label className="min-w-0 space-y-1 text-ds-12 text-foreground">
            <span className="block font-semibold">{wordInLang("jw.sc.start", "Start time")}</span>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              // min-w-0 + no native appearance: iOS gives date/time fields an
              // intrinsic width wider than half a phone dialog, so the pair
              // overlapped and ran off the edge (owner, iPhone, 2026-10-08).
              // With no native appearance iOS also pins the value to the top
              // of the 44px box and centres it, ignoring text-left on the
              // input: py-2.5 centres it vertically and the
              // ::-webkit-date-and-time-value rule lines it up left
              // (measured on the iOS 26.5 simulator, 2026-10-11, Q1548).
              className="block w-full min-w-0 appearance-none min-h-[44px] rounded-ds-md border border-border px-3 py-2.5 bg-background text-left [&::-webkit-date-and-time-value]:text-left"
            />
          </label>
        </div>
      </BrandConfirmDialog>
  );
}

export function ScheduleChangeControl({
  jobId,
  jobTitle,
  userId,
  dateNeeded,
  startTime,
  hideAsk = false,
  askedOfMeOnly = false,
  otherFirst = null,
  viewer,
}: {
  jobId: string;
  jobTitle: string | null;
  userId: string;
  dateNeeded: string;
  startTime: string | null;
  /** A collapsed card: draw only a request waiting on this person (Q1551). */
  askedOfMeOnly?: boolean;
  /** JOB-248: the other person's first name, so the request reads "Sam asked…" (null: "They asked…"). */
  otherFirst?: string | null;
  /** The card draws the ask as a button in its own action row (the poster's
   *  ScheduledStep), so this block shows only the request's state. */
  hideAsk?: boolean;
  /** JOB-618/JOB-625: who reads it ("helper" or "poster"). */
  viewer?: ScheduleViewer;
}) {
  useLanguage(); // JOB-252: re-drawn in the reader's language
  const [asking, setAsking] = useState(false);
  const { busy, act } = useScheduleChangeAct(jobId, userId);
  const { data: pending } = usePendingScheduleChange(jobId);

  const askedOfMe = !!pending && pending.responder_id === userId;
  const askedByMe = !!pending && pending.requested_by === userId;
  if (hideAsk && !pending) return null;
  if (askedOfMeOnly && !askedOfMe) return null;
  // JOB-618: the job's current slot, through the one start-time rule (when -> jobStartTimeLabel).
  const currentWhen = when(dateNeeded, startTime);

  return (
    <div className="px-4 py-2 border-t border-border/20 space-y-2" data-schedule-change onClick={(e) => e.stopPropagation()}>
      {askedOfMe && pending && (
        <div className="space-y-2">
          <p className="text-ds-12 text-foreground leading-snug">
            <CalendarClock className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden />
            {otherFirst ? wordInLang("jw.sc.askedNamed", `${otherFirst} asked to move this to`, { name: otherFirst }) : wordInLang("jw.sc.askedAnon", "They asked to move this to")}{" "}
            <span className="font-semibold">{when(pending.new_date, pending.new_start_time)}</span>.{" "}
            {wordInLang("jw.sc.unless", "Nothing changes unless you accept.")}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const s = await respondScheduleChange(pending.id, true);
                  if (s === "accepted") return wordInLang("jw.sc.accepted", "Accepted. The job has the new date and time.");
                  if (s === "clash") return { warn: clashWarning(viewer, otherFirst) };
                  return { warn: expiredMessage(s) };
                })
              }
              // SECONDARY, never the gradient primary (owner, 2026-10-05): this block
              // sits on cards whose ONE primary is the job's own next move (Accept
              // Job on an offer), and a second gradient button beside it read as
              // a disabled primary. Guard: src/test/offerCardHierarchy.test.tsx.
              className="min-h-[44px] px-4 rounded-ds-md text-ds-12 font-semibold border disabled:opacity-40"
              style={{ color: "hsl(var(--primary))", borderColor: "hsl(var(--primary) / 0.35)" }}
            >
              {wordInLang("jw.sc.accept", "Accept")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const s = await respondScheduleChange(pending.id, false);
                  // Q2326: declining a come-back offer sends the refund request on to Helpr.
                  if (s === "declined:refund") return wordInLang("jw.sc.declinedRefund", "Declined. Our team will decide the refund.");
                  return s === "declined" ? wordInLang("jw.sc.declined", "Declined. The original date and time stay.") : { warn: expiredMessage(s) };
                })
              }
              className="min-h-[44px] px-4 rounded-ds-md text-ds-12 font-semibold border border-border disabled:opacity-40"
            >
              {wordInLang("jw.sc.decline", "Decline")}
            </button>
            {/* Board 66/172: the answer can be another time. Asking again replaces this request and tells them. */}
            <InlineTextButton
              disabled={busy}
              onClick={() => setAsking(true)}
              className="text-ds-12 font-semibold underline underline-offset-2 disabled:opacity-40"
              style={{ color: "hsl(var(--bark))" }}
            >
              {wordInLang("jw.sc.suggest", "Suggest another time")}
            </InlineTextButton>
          </div>
        </div>
      )}

      {askedByMe && pending && (
        <div className="space-y-1">
          <p className="text-ds-11 text-muted-foreground leading-snug">
            {askedByMeLine(when(pending.new_date, pending.new_start_time), otherFirst, currentWhen)}
          </p>
          {/* Board 66/172 slice 3: whoever asked can take it back while it is pending. */}
          <InlineTextButton
            disabled={busy}
            onClick={() =>
              act(async () => {
                const s = await withdrawScheduleChange(pending.id);
                if (s === "withdrawn") return wordInLang("jw.sc.withdrawn", "Request withdrawn. The date and time stay as they are.");
                // Answered or lapsed in the meantime: nothing left to take back (the card re-reads what happened).
                return { warn: s === "expired" ? expiredMessage(s) : wordInLang("jw.sc.answered", "It was already answered, so there's nothing to take back.") };
              })
            }
            className="text-ds-11 font-semibold underline underline-offset-2 disabled:opacity-40"
            style={{ color: "hsl(var(--bark))" }}
          >
            {wordInLang("jw.sc.withdraw", "Withdraw request")}
          </InlineTextButton>
        </div>
      )}

      {!askedOfMe && !hideAsk && (
        <InlineTextButton
          onClick={() => setAsking(true)}
          className="text-ds-11 font-semibold underline underline-offset-2"
          style={{ color: "hsl(var(--bark))" }}
        >
          {askedByMe ? wordInLang("jw.sc.askDifferent", "Ask for a different date or time") : wordInLang("jw.sc.askNew", "Ask for a new date or time")}
        </InlineTextButton>
      )}

      {(!hideAsk || askedOfMe) && (
        <ScheduleChangeAskDialog
          open={asking}
          onOpenChange={setAsking}
          jobId={jobId}
          jobTitle={jobTitle}
          userId={userId}
          dateNeeded={dateNeeded}
          startTime={startTime}
          viewer={viewer}
          otherFirst={otherFirst}
        />
      )}
    </div>
  );
}
