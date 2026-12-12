/**
 * Off-the-job gate: a job thread is read-only once either person in it is no
 * longer on the job.
 *
 * Owner decision 2026-09-25 (docs/OPEN.md Q407 addendum 14): once someone is
 * off a job (rejected applicant, crew member removed from the roster, declined
 * or expired offeree) neither side may start a new message with them on that
 * job; earlier messages stay readable. The server enforces it in the messages
 * INSERT gate (can_message_in_job + can_send_message_to_in_job, migrations
 * 20260925175953 and 20260925230845), which refuses with a bare 42501.
 *
 * The client never re-implements the rule. It asks the server's own read,
 * get_off_job_thread_state(job, other), which answers 'self' (the viewer is
 * off the job), 'other' (the person they are talking to is, and the viewer
 * already has a thread with them) or null. The composer is then replaced by a
 * read-only notice, the lockout's pattern (src/lib/messagingLockout.ts), so a
 * send that RLS will refuse is never offered.
 *
 * The copy names what happened, never a role: every account posts and does
 * jobs, so it must read correctly whichever side the viewer is on.
 */
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";
import { isTeamThreadKey } from "@/lib/teamThread";
import type { Conversation } from "@/components/messages/types";
import { wordInLang } from "@/lib/i18n/inLang";

export type OffJobState = "self" | "other";

// FTU-0483: what happened first, in plain words, then that the chat can still be read (es twins in esMessages.ts).
export function offJobNotice(state: OffJobState): string {
  return state === "self"
    ? wordInLang("msg.offJob.self", "You're no longer on this job, so this chat is closed. You can still read it.")
    : wordInLang("msg.offJob.other", "They're no longer on this job, so this chat is closed. You can still read it.");
}

export function offJobToast(): string {
  return t("msg.toast.offJob");
}

/**
 * The server's answer, or null when there is nothing to say or it could not
 * be asked. Any error, including the RPC not being deployed yet (PGRST202),
 * fails open to null: the server still refuses the send, and the send path
 * keeps its ordinary handling.
 */
export async function fetchOffJobState(
  jobId: string,
  otherUserId: string | null | undefined,
): Promise<OffJobState | null> {
  if (!jobId) return null;
  // nullable-arg: _other is NULL when the other party deleted their account
  // (messages.receiver_id ON DELETE SET NULL); get_off_job_thread_state then
  // answers only for the viewer ('self' or NULL), never 'other'.
  const { data, error } = await supabase.rpc("get_off_job_thread_state", {
    _job_id: jobId,
    // Q262: the other party may have deleted their account; the viewer's own
    // status is still worth asking about.
    _other: otherUserId ?? (null as unknown as string),
  });
  if (error) {
    if (!isMissingRpcNamed(error, "get_off_job_thread_state")) {
      report(error, { severity: "warning", tags: { source: "offJobGate.fetchOffJobState" } });
    }
    return null;
  }
  return data === "self" || data === "other" ? data : null;
}

/**
 * Whether the open thread is read-only because someone in it is off the job.
 * Not asked while `skip` (another notice already owns the dock). A refusal the
 * send path recorded on the open conversation wins immediately; reopening the
 * thread from the inbox asks the server again.
 */
export function useOffJobState({
  activeConvo,
  userId,
  skip,
}: {
  activeConvo: Conversation | null;
  userId: string | null;
  skip: boolean;
}): OffJobState | null {
  // A "Louisiana Helpr Team" thread has no job to be off (src/lib/teamThread.ts).
  const jobId = isTeamThreadKey(activeConvo?.jobId) ? "" : activeConvo?.jobId ?? "";
  const otherUserId = activeConvo?.otherUserId ?? null;
  // A deleted counterparty keys as "deleted", never "" (messagesReceiverNullable).
  const key = `${jobId}|${otherUserId ?? "deleted"}`;
  const [answer, setAnswer] = useState<{ key: string; state: OffJobState | null } | null>(null);

  useEffect(() => {
    if (skip || !userId || !jobId) return;
    let cancelled = false;
    fetchOffJobState(jobId, otherUserId).then(
      (state) => {
        if (!cancelled) setAnswer({ key, state });
      },
      // fetchOffJobState never rejects (errors resolve to null); nothing to do.
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [skip, userId, jobId, otherUserId, key]);

  if (skip) return null;
  if (activeConvo?.offJobState) return activeConvo.offJobState;
  return answer?.key === key ? answer.state : null;
}
