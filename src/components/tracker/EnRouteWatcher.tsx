import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { subscribeJobRealtime } from "@/lib/jobRealtimeBus";
import { askForEnRouteCheck, EN_ROUTE_CHECK_EVENT } from "@/lib/enRouteCheckEvent";
import {
  acquireEnRouteWatch, endEnRouteWatch, endUnheldEnRouteWatch, enRouteWatchState, keepEnRouteWatchesAcrossPages, liveEnRouteWatchIds, subscribeEnRouteWatches,
} from "@/lib/enRouteWatchStore";
import { jobRowEndsEnRouteWatch } from "./enRouteJobGate";

/**
 * A forgotten "On my way" must not share someone's location all day: a row nobody has written to for this long is not
 * picked up on its own, and a watch no longer runs past it. Opening the job's card starts it again.
 */
const EN_ROUTE_MAX_MS = 6 * 60 * 60_000;

type Row = { id: string; job_id: string; status: string; updated_at: string | null };

/** This Helpr's rows that are on the way right now, on a job that is still theirs and still live. */
async function readOnTheWay(userId: string): Promise<Row[]> {
  const rows = (unwrap(
    await supabase.from("job_tracking").select("id, job_id, status, updated_at")
      .eq("helper_id", userId).eq("status", "on_the_way")
      .gte("updated_at", new Date(Date.now() - EN_ROUTE_MAX_MS).toISOString())
      .order("updated_at", { ascending: false }).limit(5),
  ) ?? []) as Row[];
  if (rows.length === 0) return [];
  const jobs = (unwrap(
    await supabase.from("jobs").select("id, status, helper_id").in("id", rows.map((r) => r.job_id)).limit(5),
  ) ?? []) as { id: string; status: string | null; helper_id: string | null }[];
  return rows.filter((r) => {
    const job = jobs.find((j) => j.id === r.job_id);
    return !!job && !jobRowEndsEnRouteWatch(job, userId);
  });
}

/** One running watch's own ears: the job or the tracking row moving on ends it, whichever page is open. */
function WatchEnds({ trackingId, userId }: { trackingId: string; userId: string }) {
  const watch = enRouteWatchState(trackingId);
  const jobId = watch?.jobId ?? null;
  const startedAt = watch?.startedAt ?? 0;
  useEffect(() => {
    if (!jobId) return;
    const offJob = subscribeJobRealtime(jobId, "job", (p) => {
      if (jobRowEndsEnRouteWatch((p.new ?? {}) as { status?: unknown; helper_id?: unknown }, userId)) endEnRouteWatch(trackingId);
    }, { onRecovered: askForEnRouteCheck });
    const offTracking = subscribeJobRealtime(jobId, "tracking", (p) => {
      const row = (p.new ?? {}) as { id?: unknown; status?: unknown };
      if (row.id === trackingId && typeof row.status === "string" && row.status !== "on_the_way") endEnRouteWatch(trackingId);
    });
    const cap = setTimeout(() => endEnRouteWatch(trackingId), Math.max(0, startedAt + EN_ROUTE_MAX_MS - Date.now()));
    return () => { offJob(); offTracking(); clearTimeout(cap); };
  }, [jobId, trackingId, userId, startedAt]);
  return null;
}

/** JOB-259: keeps the Helpr's en-route watch running across every page. Renders nothing. */
export default function EnRouteWatcher({ userId }: { userId: string }) {
  const ids = useSyncExternalStore(subscribeEnRouteWatches, liveEnRouteWatchIds);
  useOnTheWayCheck(userId);
  return <>{ids.map((id) => <WatchEnds key={id} trackingId={id} userId={userId} />)}</>;
}

/** Looks on mount, on coming back to the app, and when the chat says "On my way" was just set. */
function useOnTheWayCheck(userId: string): void {
  useEffect(() => {
    let gone = false;
    const stopKeeping = keepEnRouteWatchesAcrossPages();
    const check = async () => {
      const before = liveEnRouteWatchIds();
      try {
        const rows = await readOnTheWay(userId);
        if (gone) return;
        const live = new Set(rows.map((r) => r.id));
        // A watch that was already running when the read began and is not on the way any more has nothing to share.
        for (const id of before) if (!live.has(id)) endUnheldEnRouteWatch(id);
        // Take it up and let go at once: with the app keeping watches, it runs on without a holder.
        for (const r of rows) if (!enRouteWatchState(r.id)) acquireEnRouteWatch(r.id, r.job_id)();
      } catch (err) {
        report(err, { severity: "warning", tags: { source: "EnRouteWatcher.check" } });
      }
    };
    const run = () => { void check(); };
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    run();
    window.addEventListener(EN_ROUTE_CHECK_EVENT, run);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gone = true;
      window.removeEventListener(EN_ROUTE_CHECK_EVENT, run);
      document.removeEventListener("visibilitychange", onVisible);
      stopKeeping();
    };
  }, [userId]);
}
