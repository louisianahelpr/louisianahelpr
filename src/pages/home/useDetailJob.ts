import { useState, useCallback, useEffect, useRef, type SetStateAction } from "react";
import { useLocation, useNavigate, type useSearchParams } from "react-router-dom";
import { KEEP_PAGE } from "@/lib/keepPage";
import type { EnrichedJob } from "@/components/dashboard/types";
import { toast } from "sonner";
import { loadModule, untilReload } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";
import { wordInLang } from "@/lib/i18n/inLang";

type SetSearchParams = ReturnType<typeof useSearchParams>[1];

/** The history-state key on the entry opening a job pushes. */
const SHEET_ENTRY = "memberJobSheet";
const stateObject = (state: unknown): Record<string, unknown> =>
  state && typeof state === "object" ? (state as Record<string, unknown>) : {};

// The pin read loads on use (Q2705 pass 3: it stays off /jobs' first-screen download), as openJobFromPin does.
const fetchJobForPin = (jobId: string): Promise<EnrichedJob | null> =>
  loadModule(() => import("@/components/browseMap/fetchJobForPin")).then((m) => (m ? m.fetchJobForPin(jobId) : untilReload()));

type UseDetailJobArgs = {
  containerRef: React.RefObject<HTMLDivElement>;
  searchParams: URLSearchParams;
  setSearchParams: SetSearchParams;
  allJobs: EnrichedJob[];
  /** The feed's first page has settled (Dashboard's `!loading`). Only then is a `?job=` id missing from `allJobs`
   *  worth one direct read (fix queue 12-03 JOB-001). */
  feedSettled?: boolean;
  /** People the viewer blocked or who blocked the viewer (useDashboardData). A linked job read directly is held to the
   *  same rule as the feed: one of theirs is treated as not open (JOB-001 review follow-up). */
  blockedUserIds?: ReadonlySet<string>;
};

// The job-detail dialog's open/close lifecycle: which job is open, the
// feed-scroll snapshot restored on close, the ?job=<id> URL mirroring, and
// the one-shot restore of the dialog from that URL param on mount. Extracted
// verbatim from Dashboard so the page focuses on composition.
export function useDetailJob({ containerRef, searchParams, setSearchParams, allJobs, feedSettled = false, blockedUserIds }: UseDetailJobArgs) {
  const [detailJob, setDetailJob] = useState<EnrichedJob | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const onSheetEntry = stateObject(location.state)[SHEET_ENTRY] === true;
  const leaving = useRef(false);
  useEffect(() => { leaving.current = false; }, [location]);
  // Read when the direct job read answers, so a block list that loads meanwhile still counts.
  const blockedRef = useRef(blockedUserIds);
  blockedRef.current = blockedUserIds;
  // Scroll-position snapshot — captured the moment a detail dialog opens,
  // then restored to the same scrollTop on close. Without it the dashboard
  // feed silently snaps back to the top when the user dismisses the dialog,
  // which feels broken on a long-scroll session. The container is the
  // PullToRefreshWrapper's div (PageScaffold panel scroll surface) so the
  // restore lands on the same surface the user was scrolling.
  const detailScrollSnapshotRef = useRef<number | null>(null);

  // Open a job detail dialog while snapshotting the feed's scroll position
  // so it can be restored when the dialog closes (see closeDetailJob).
  // Accepts a setter-style arg matching React.Dispatch so the
  // BrowseTasksFeed prop signature (Dispatch<SetStateAction<...>>) keeps
  // its existing call sites untouched.
  const openDetailJob = useCallback((value: SetStateAction<EnrichedJob | null>) => {
    const el = containerRef.current;
    if (el) detailScrollSnapshotRef.current = el.scrollTop;
    setDetailJob(value);
    // Mirror the open job into the URL (?job=<id>). This is what lets a jump to a sub-route from inside the dialog
    // (/subscription) return to the open job on Back, instead of dropping onto the bare list.
    // JFI-02: opening PUSHES one entry, as the visitor's sheet does (useGuestJobSheet), so Back closes the job and the
    // list is still there; it used to replace the list's own entry, and Back left Jobs. Going from one open job to the
    // next stays on that one entry.
    if (value && typeof value !== "function") {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("job", value.id);
        // The feed is Jobs > Browse (/jobs). A bare /jobs?job=<id> is an OLD
        // My Jobs link and opens Working (JobsSection.resolveJobsTab), so the
        // open job must name its tab or tapping a Browse card jumped to
        // Working (dashboards build run 4; same rule as feedLinkForward.ts).
        if (!next.has("tab")) next.set("tab", "browse");
        return next;
      }, { replace: onSheetEntry, state: { ...stateObject(location.state), [SHEET_ENTRY]: true, [KEEP_PAGE]: true } });
    }
  }, [containerRef, setSearchParams, onSheetEntry, location.state]);

  const restoreScroll = useCallback(() => {
    const snapshot = detailScrollSnapshotRef.current;
    detailScrollSnapshotRef.current = null;
    if (snapshot == null) return;
    // Two rAFs: first lets React commit the dialog-close, second runs
    // after the browser paints so the restored scrollTop sticks.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = containerRef.current;
        if (el) el.scrollTop = snapshot;
      });
    });
  }, [containerRef]);

  // Close the detail dialog and restore the feed scroll position captured
  // at open time. We restore after a microtask to outlast any layout-shift
  // the closing dialog might cause, and clear the snapshot so a future
  // open captures a fresh value.
  const closeDetailJob = useCallback(() => {
    setDetailJob(null);
    // Pops only the entry openDetailJob pushed; a job opened from a link drops ?job= in place.
    // Once: a second close in the same moment must not step back past the list.
    if (onSheetEntry) {
      if (!leaving.current) { leaving.current = true; navigate(-1); }
    }
    else setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("job");
      return next;
    }, { replace: true });
    restoreScroll();
  }, [restoreScroll, setSearchParams, onSheetEntry, navigate]);

  // Back (or Forward) to an entry without ?job= closes the sheet with it, on the list where it was.
  const jobParam = searchParams.get("job");
  const hadJobParam = useRef(!!jobParam);
  const closeRef = useRef(restoreScroll);
  closeRef.current = restoreScroll;
  useEffect(() => {
    if (hadJobParam.current && !jobParam) {
      setDetailJob(null);
      closeRef.current();
    }
    hadJobParam.current = !!jobParam;
  }, [jobParam]);

  // Re-open the detail dialog from the URL on mount (?job=<id>). Add-only and
  // one-shot: it restores the dialog after returning from a sub-route like
  // /subscription, but never clears the param (close handles that), so it can't
  // race the open/close writers above. Retries until the job feed has loaded.
  //
  // JOB-001 (fix queue 12-03): every job alert ("New job posted", saved searches, native push) links
  // /home?job=<id>, and allJobs holds only the feed pages loaded so far. A job past page 1, or one that was filled,
  // cancelled or expired, opened nothing and said nothing. Once the first page has settled and the id is not on it,
  // the job is read once from open_jobs_browse (fetchJobForPin, the map's same read): open it, or say it isn't open
  // and drop the param.
  const restoredJobParam = useRef(false);
  useEffect(() => {
    if (restoredJobParam.current) return;
    const id = searchParams.get("job");
    if (!id) {
      restoredJobParam.current = true;
      return;
    }
    const match = allJobs.find((j) => j.id === id);
    if (match) {
      setDetailJob(match);
      restoredJobParam.current = true;
      return;
    }
    if (!feedSettled) return;
    restoredJobParam.current = true;
    const dropParam = () => setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("job");
      return next;
    }, { replace: true });
    void fetchJobForPin(id).then(
      (job) => {
        const blocked = !!job?.customer_id && !!blockedRef.current?.has(job.customer_id);
        if (job && !blocked) {
          setDetailJob(job);
          return;
        }
        toast.error(wordInLang("jobs.linkJobGone", "That job isn’t open anymore."));
        dropParam();
      },
      (err: unknown) => {
        report(err, { severity: "warning", tags: { source: "useDetailJob.linkedJobLookup" }, context: { job_id: id } });
        toast.error(wordInLang("jobs.linkJobLoadFailed", "Couldn’t open that job. Check your connection and try again."));
        dropParam();
      },
    );
  }, [searchParams, allJobs, feedSettled, setSearchParams]);

  return { detailJob, openDetailJob, closeDetailJob };
}
