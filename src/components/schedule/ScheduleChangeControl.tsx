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
import { fetchPendingScheduleChange, requestScheduleChange, respondScheduleChange, withdrawScheduleChange } from "@/lib/scheduleChange";

const when = (date: string, time: string | null) =>
  `${formatJobDate(date)}${time ? ` at ${jobStartTimeLabel(time) ?? time.slice(0, 5)}` : ""}`;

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
  if (status === "expired:new_time_passed") return "That new time had already started, so it couldn't be applied. The job keeps its original date and time, and they've been told.";
  if (status === "expired:job_started") return "The job's original start arrived before this was answered, so nothing changed. They've been told.";
  if (status === "expired:job_changed") return "The job changed after they asked, so nothing changed. They've been told.";
  if (status === "expired:come_back_lapsed") return "That offer to come back wasn't accepted in time, so our team will decide the refund. They've been told.";
  return "That request has expired, so nothing changed.";
}

/**
 * FTU-0413: an Accept that hit a double booking. The Helpr is the one booked, so the Helpr's own card says "You're",
 * and the poster's names the Helpr.
 */
export function scheduleClashMessage(viewer: "poster" | "helper" | undefined, otherFirst: string | null): string {
  const who = viewer === "helper" ? "You're" : `${otherFirst ?? "Your Helpr"} is`;
  return `${who} already booked then, so this change couldn't be made. The original time stays.`;
}

/** Re-read the request and both activity lists after a change to it. */
function useSettleScheduleChange(jobId: string, userId: string) {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["schedule-change", jobId] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.activity.posted(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.activity.applied(userId) }),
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
      toast.error(userFacingError(err, "Couldn't update the date change. Check your connection and try again."));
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobId: string;
  jobTitle: string | null;
  userId: string;
  dateNeeded: string;
  startTime: string | null;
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
        title={`New date or time for "${jobTitle ?? "this job"}"`}
        description="The other person has to accept before anything changes. If they decline or don't answer before the current start, the job stays as it is and the usual cancellation rules apply. Pay doesn't change."
        primaryLabel={busy ? "Sending…" : "Send request"}
        primaryDisabled={busy || !date || unchanged}
        onPrimary={(e) => {
          e.preventDefault();
          void act(async () => {
            await requestScheduleChange(jobId, date, time ? `${time}:00` : null);
            onOpenChange(false);
            return "Request sent. Nothing changes unless they accept.";
          });
        }}
        secondaryLabel="Cancel"
      >
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3">
          <label className="min-w-0 space-y-1 text-ds-12 text-foreground">
            <span className="block font-semibold">Date</span>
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
            <span className="block font-semibold">Start time</span>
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
  otherName = null,
  viewer,
}: {
  jobId: string;
  jobTitle: string | null;
  userId: string;
  dateNeeded: string;
  startTime: string | null;
  /** A collapsed card: draw only a request waiting on this person (Q1551). */
  askedOfMeOnly?: boolean;
  /** The card draws the ask as a button in its own action row (the poster's
   *  ScheduledStep), so this block shows only the request's state. */
  hideAsk?: boolean;
  /** FTU-0413: the other person on the job, as stored; the status lines name them. */
  otherName?: string | null;
  /** FTU-0413: whose card this is, so a clash says who is booked ("You're" on the Helpr's own card). */
  viewer?: "poster" | "helper";
}) {
  const [asking, setAsking] = useState(false);
  const otherFirst = (otherName ?? "").trim().split(/\s+/)[0] || null;
  const { busy, act } = useScheduleChangeAct(jobId, userId);
  const { data: pending } = usePendingScheduleChange(jobId);

  const askedOfMe = !!pending && pending.responder_id === userId;
  const askedByMe = !!pending && pending.requested_by === userId;
  if (hideAsk && !pending) return null;
  if (askedOfMeOnly && !askedOfMe) return null;

  return (
    <div className="px-4 py-2 border-t border-border/20 space-y-2" data-schedule-change onClick={(e) => e.stopPropagation()}>
      {askedOfMe && pending && (
        <div className="space-y-2">
          <p className="text-ds-12 text-foreground leading-snug">
            <CalendarClock className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden />
            {otherFirst ?? "They"} asked to move this to <span className="font-semibold">{when(pending.new_date, pending.new_start_time)}</span>.
            Nothing changes unless you accept.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const s = await respondScheduleChange(pending.id, true);
                  if (s === "accepted") return "Accepted. The job has the new date and time.";
                  if (s === "clash") return { warn: scheduleClashMessage(viewer, otherFirst) };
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
              Accept
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const s = await respondScheduleChange(pending.id, false);
                  // Q2326: declining a come-back offer sends the refund request on to Helpr.
                  if (s === "declined:refund") return "Declined. Our team will decide the refund.";
                  return s === "declined" ? "Declined. The original date and time stay." : { warn: expiredMessage(s) };
                })
              }
              className="min-h-[44px] px-4 rounded-ds-md text-ds-12 font-semibold border border-border disabled:opacity-40"
            >
              Decline
            </button>
            {/* Board 66/172: the answer can be another time. Asking again replaces this request and tells them. */}
            <InlineTextButton
              disabled={busy}
              onClick={() => setAsking(true)}
              className="text-ds-12 font-semibold underline underline-offset-2 disabled:opacity-40"
              style={{ color: "hsl(var(--bark))" }}
            >
              Suggest another time
            </InlineTextButton>
          </div>
        </div>
      )}

      {askedByMe && pending && (
        <div className="space-y-1">
          <p className="text-ds-11 text-muted-foreground leading-snug">
            You asked to move this to {when(pending.new_date, pending.new_start_time)}. Waiting for {otherFirst ?? "an answer"}.
            {otherFirst ? " If they don't answer" : " If nobody answers"} before the current start, nothing changes.
          </p>
          {/* Board 66/172 slice 3: whoever asked can take it back while it is pending. */}
          <InlineTextButton
            disabled={busy}
            onClick={() =>
              act(async () => {
                const s = await withdrawScheduleChange(pending.id);
                if (s === "withdrawn") return "Request withdrawn. The date and time stay as they are.";
                // Answered or lapsed in the meantime: nothing left to take back (the card re-reads what happened).
                return { warn: s === "expired" ? expiredMessage(s) : "It was already answered, so there's nothing to take back." };
              })
            }
            className="text-ds-11 font-semibold underline underline-offset-2 disabled:opacity-40"
            style={{ color: "hsl(var(--bark))" }}
          >
            Withdraw request
          </InlineTextButton>
        </div>
      )}

      {!askedOfMe && !hideAsk && (
        <InlineTextButton
          onClick={() => setAsking(true)}
          className="text-ds-11 font-semibold underline underline-offset-2"
          style={{ color: "hsl(var(--bark))" }}
        >
          {askedByMe ? "Ask for a different date or time" : "Ask for a new date or time"}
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
        />
      )}
    </div>
  );
}
