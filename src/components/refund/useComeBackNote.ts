import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { comeBackWhen } from "@/lib/comeBackWhen";
import { comeBackDoneNote } from "@/lib/continueDayWords";
import { report } from "@/lib/errorLogger";
import { loadModule, untilReload } from "@/lib/loadModule";

/**
 * JOB-486: while an accepted "come back and finish" time is ahead, the server refuses the Helpr's Mark it done
 * (completion_before_come_back). The note that greys the button and says when it turns on, or null.
 *
 * Reads only while `enabled` AND the job's start is still ahead (accepting moved the job's date and start to the
 * agreed time), from the same cache entry as useRefundRequest. lib/refundRequests loads on demand, as in
 * useRefundWaiting: the job cards are on a first screen (jobsFirstScreenStaysLight).
 */
const refundRequestsModule = () => loadModule(() => import("@/lib/refundRequests"));
const fetchLatest = async (jobId: string) => ((await refundRequestsModule()) ?? (await untilReload())).fetchLatestRefundRequest(jobId);

type Latest = { status?: string; closed_reason?: string | null } | null | undefined;
const comingBack = (r: Latest) => r?.status === "coming_back" || r?.closed_reason === "coming_back";
/** setTimeout's longest delay; past it, wake and set the next one. */
const MAX_DELAY = 2_147_483_647;

export function useComeBackNote(
  jobId: string | null | undefined,
  job: { date_needed?: string | null; start_time?: string | null } | null | undefined,
  enabled: boolean,
): string | null {
  const client = useContext(QueryClientContext);
  const [agreed, setAgreed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const when = enabled && jobId && job ? comeBackWhen(job, new Date(now)) : null;
  const ahead = !!when?.ahead;
  const startsAt = when?.startsAt ?? null;

  // The button turns on at the agreed minute, not at the next refresh.
  useEffect(() => {
    if (!ahead || startsAt === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(MAX_DELAY, Math.max(0, startsAt - Date.now()) + 50));
    return () => clearTimeout(timer);
  }, [ahead, startsAt, now]);

  useEffect(() => {
    if (!ahead || !jobId) return;
    let live = true;
    const read = client
      ? client.fetchQuery({ queryKey: ["refund-request", jobId], queryFn: () => fetchLatest(jobId), staleTime: 30_000 })
      : fetchLatest(jobId);
    read.then(
      (r) => { if (live) setAgreed(comingBack(r)); },
      (err) => report(err, { severity: "warning", tags: { area: "refund", op: "useComeBackNote" }, context: { jobId } }),
    );
    const unsubscribe = client?.getQueryCache().subscribe((e) => {
      if (!live || e.query.queryKey[0] !== "refund-request" || e.query.queryKey[1] !== jobId) return;
      setAgreed(comingBack(e.query.state.data as Latest));
    });
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, [client, jobId, ahead]);

  return ahead && agreed && job?.date_needed ? comeBackDoneNote({ date_needed: job.date_needed, start_time: job.start_time }) : null;
}
