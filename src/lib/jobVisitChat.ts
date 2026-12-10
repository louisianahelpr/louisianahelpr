/**
 * Job visits open messaging (owner 2026-12-09, 20261209235001_job_visits_open_messaging.sql): once the poster accepts a
 * Helpr's visit to see the job, the two can message about that job while it is open, and the Helpr may write first.
 * ChatView's poster-first lock (an applicant waits for the poster's first message) would hold a visiting Helpr's
 * composer, so it asks the server's own read, job_visit_chat_open(job), which answers only for the caller.
 * Fails closed to false on any error (the lock stays; the server is still the gate either way).
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";
import { isTeamThreadKey } from "@/lib/teamThread";

async function fetchJobVisitChatOpen(jobId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("job_visit_chat_open", { p_job_id: jobId });
    if (error) {
      if (!isMissingRpcNamed(error, "job_visit_chat_open")) {
        report(error, { severity: "warning", tags: { source: "jobVisitChat.fetchJobVisitChatOpen" } });
      }
      return false;
    }
    return data === true;
  } catch (e) {
    // A client without the call (offline, a test double): the lock stays, nothing else changes.
    report(e, { severity: "warning", tags: { source: "jobVisitChat.fetchJobVisitChatOpen" } });
    return false;
  }
}

/** True when the caller has an accepted visit on this thread's open job. Not asked while `skip`. */
export function useJobVisitChatOpen(jobId: string | null | undefined, skip: boolean): boolean {
  const id = !jobId || isTeamThreadKey(jobId) ? "" : jobId;
  const [answer, setAnswer] = useState<{ id: string; open: boolean } | null>(null);
  useEffect(() => {
    if (skip || !id) return;
    let cancelled = false;
    void fetchJobVisitChatOpen(id).then((open) => {
      if (!cancelled) setAnswer({ id, open });
    });
    return () => {
      cancelled = true;
    };
  }, [skip, id]);
  return !skip && answer?.id === id && answer.open;
}
