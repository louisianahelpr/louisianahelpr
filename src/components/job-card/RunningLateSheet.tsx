import { useState } from "react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { unwrapMutation, mutationErrorMessage } from "@/lib/mutationResult";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { FilterChip } from "@/components/ui/FilterChip";
import { hapticError, hapticSuccess } from "@/lib/haptics";

// JWO-30 (12-28): it stopped at 30, so a longer delay told the poster a time that was wrong. The server takes up to 180
// (helper_running_late).
const MINUTES = [10, 20, 30, 45, 60, 90, 120, 180] as const;
/** "45 min", "1 hour", "1 hour 30 min", "2 hours". */
const lateLabel = (m: number): string => {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} hour${h === 1 ? "" : "s"}${m % 60 ? ` ${m % 60} min` : ""}`;
};
/** The same, in a sentence: "20 minutes late", "1 hour late". */
const lateWords = (m: number): string => (m < 60 ? `${m} minutes` : lateLabel(m));

/** The words the poster gets. One place, so the test and the sheet say the same thing. */
export function runningLateMessage(minutes: number): string {
  return `Running about ${minutes} minutes late. Sorry for the wait.`;
}

/**
 * JOB-610: the alert now goes through helper_running_late (a chat row plus an always-on notice), not a plain message.
 * Board 187: a one-tap "Running late" for the Helpr on the day: 10 minutes to
 * 3 hours, and the poster gets a message in their chat with this job right
 * away (an ordinary message from the Helpr, the same row Messages sends, so
 * the chat's own safety rules apply). "Need a new time" hands over to the
 * existing date-change request instead. Names, never pronouns.
 */
export function RunningLateSheet({
  open,
  onOpenChange,
  jobId,
  posterId,
  posterName,
  userId,
  onNeedNewTime,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobId: string;
  posterId: string;
  /** The poster's name as the card has it ("" when unknown). */
  posterName: string;
  userId: string;
  /** Opens the existing "Ask for a new date or time" request; absent when a request is not allowed. */
  onNeedNewTime?: () => void;
}) {
  const [minutes, setMinutes] = useState<number>(10);
  const [sending, setSending] = useState(false);
  // By first name when the card has it; never he/she, never "the poster".
  const first = posterName.trim().split(/\s+/)[0] ?? "";
  const send = async () => {
    setSending(true);
    try {
      // JOB-610 (fix queue 12-03 Q4-61): the server sends the chat row AND an always-on "Running late" notice with the
      // new arrival time, so a muted chat or a recent message alert never swallows it. Before that RPC is deployed
      // (PGRST202), the chat row alone, as before.
      const { error } = await supabase.rpc("helper_running_late", { p_job_id: jobId, p_minutes: minutes });
      if (isMissingRpcNamed(error, "helper_running_late")) {
        unwrapMutation(
          await supabase
            .from("messages")
            .insert({ job_id: jobId, sender_id: userId, receiver_id: posterId, content: runningLateMessage(minutes), client_id: crypto.randomUUID() })
            .select("id"),
          { action: "tell them you're running late" },
        );
      } else if (error) {
        throw error;
      }
      hapticSuccess();
      toast(first ? `Sent to ${first}.` : `Sent: about ${lateWords(minutes)} late.`);
      onOpenChange(false);
    } catch (err) {
      hapticError();
      toast.error(rpcErrorMessage("helper_running_late", err) ?? mutationErrorMessage(err, "That didn’t send. Check your connection and try again."));
    } finally {
      setSending(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!sending) onOpenChange(o); }}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
      >
        <SheetHero title="Running late?" />
        <div role="group" aria-label="How late" className="flex flex-wrap gap-2">
          {MINUTES.map((m) => (
            <FilterChip key={m} pressed={minutes === m} onClick={() => setMinutes(m)}>
              {lateLabel(m)}
            </FilterChip>
          ))}
          {onNeedNewTime && (
            <FilterChip onClick={() => { onOpenChange(false); onNeedNewTime(); }}>
              Need a new time
            </FilterChip>
          )}
        </div>
        {/* JOB-610: helper_running_late's notice always says how late; it names an arrival time only when the job has a
            start time (20261209231600), so the sheet promises how late, never a time. */}
        <p className="mt-3 text-ds-13 text-muted-foreground">{first || "They"} get{first ? "s" : ""} an alert right away saying you're about {lateWords(minutes)} late.</p>
        <SheetFooter>
          <SheetPrimaryAction disabled={sending} onClick={() => void send()}>
            {sending ? "Sending…" : first ? `Tell ${first}` : "Send it"}
          </SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
