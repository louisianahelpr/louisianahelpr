import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { haversineMiles } from "@/lib/geo";
import { getParishCentroid } from "@/lib/parishCentroids";
import { report } from "@/lib/errorLogger";
import { useDrivingTime } from "@/hooks/useDrivingTime";
import { useViewerCredentialTier } from "@/hooks/useViewerCredentialTier";
import { useAuthReady } from "@/hooks/useAuthReady";
import type { EnrichedJob } from "../types";

/** JOB-149 (12-03): the viewer's own application, so the sheet can tell pending from declined. */
export interface ViewerApplication {
  status: string | null;
  closed_reason: string | null;
}

interface UseJobDetailDataArgs {
  job: EnrichedJob | null;
  guest: boolean;
  userLat?: number | null;
  userLng?: number | null;
}

export function useJobDetailData({ job, guest, userLat, userLng }: UseJobDetailDataArgs) {
  const [descExpanded, setDescExpanded] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  // Nonce bump tells PhotoLightbox to open in grid mode when the user
  // taps the "View all" pill on the cover. Plain number so a click
  // increments + re-fires the effect even on the same photo.
  const [gridOpenNonce, setGridOpenNonce] = useState(0);
  // WHETHER the viewer has applied to this job — null if they haven't. The
  // number itself is NOT meaningful and must never be rendered: RLS on
  // `applications` returns a helper only their OWN row, so the index below is
  // always 0 and the "position" is always 1, for every helper on every job
  // (proven live against prod: the 3rd of 4 applicants sees a count of 1).
  // Kept as a number rather than a boolean only to avoid churning the three
  // call sites that read it for null-ness.
  //
  // A per-open `applicationCount` was computed off the same fetch and returned
  // from this hook, but NO component ever consumed it — and it was equally
  // wrong for the same reason. The real figure is already on the row as
  // `applicant_count`, which `open_jobs_browse` projects; use that if a count
  // is ever wanted here.
  const [viewerAppPosition, setViewerAppPosition] = useState<number | null>(null);
  const [viewerApp, setViewerApp] = useState<ViewerApplication | null>(null);
  // The auth'd user's ID — used to hide the Share button for jobs the
  // current user posted (they're the owner, not a potential helper).
  // JOB-147 (12-03): read synchronously from the auth snapshot (ApplyBody's own source), never three
  // supabase.auth.getUser() network calls, so the pay figure and "This is your post" are right on frame one.
  const { user: authUser } = useAuthReady();
  const viewerUserId = guest ? null : authUser?.id ?? null;
  // Repeat-customer count — number of completed jobs between this
  // helper and this poster. Drives the "Worked with you N times"
  // badge that surfaces emotional re-booking trust.
  const [repeatJobs, setRepeatJobs] = useState<number>(0);
  // (The poster cancellation rate — four count:exact queries on jobs — went
  // with its display in 257646efc; PD-008 removed the orphaned fetch.)

  // (The viewerSubscriptionTier query lived here for the Helper Pro fee
  // upsell in FeeBreakdown — removed with that upsell, so the per-open
  // profiles fetch went with it.)

  // Viewer's credential tier — used to gate the Apply button when the job
  // requires a minimum tier. SHARED HOOK, SHARED CACHE: the feed mounts
  // `useViewerCredentialTier` too, so by the time a card is tapped the answer
  // is already in hand and the sheet picks its bottom on frame one instead of
  // asserting tier 0 and swapping ~95px of footer for form when the RPC lands.
  // See the long note on the hook before moving this back inline.
  const viewerTier = useViewerCredentialTier(!guest);

  // Reset transient state when the dialog switches to a new job.
  useEffect(() => {
    setLightboxIndex(null);
    setViewerAppPosition(null);
    setViewerApp(null);
    setDescExpanded(false);
  }, [job?.id]);

  // Record a view when a helper opens this job's detail dialog.
  // Fire-and-forget — we don't block the UI on this. The RPC is
  // idempotent (ON CONFLICT DO NOTHING) so repeated opens are safe.
  // Skip recording if the viewer is the poster (customer_id matches).
  useEffect(() => {
    if (guest || !job?.id || !viewerUserId) return;
    // Don't record the poster viewing their own job
    if (viewerUserId === job.customer_id) return;
    (async () => {
      try {
        // PGRST202 (the migration has merged but db-deploy has not finished)
        // is swallowed by the surrounding try/catch, same as a network error.
        await supabase.rpc("record_job_view", { p_job_id: job.id });
      } catch {
        // Non-critical — PGRST202 (not yet deployed) or network error
      }
    })();
  }, [guest, job?.id, job?.customer_id, viewerUserId]);

  // Establish whether the viewer has already applied to this job, and pick up
  // their user id while we're here.
  useEffect(() => {
    if (guest || !job?.id || !viewerUserId) return;
    let cancelled = false;
    (async () => {
      // This reads as a list fetch but RLS makes it a membership test: the
      // `applications` SELECT policy returns a helper only their own row, so
      // `rows` is either empty or a single self row. It is NOT a census of the
      // queue and must not be counted or indexed for display — see the
      // viewerAppPosition comment above.
      const { data: apps, error } = await supabase
        .from("applications")
        .select("id, helper_id, created_at, status, closed_reason")
        .eq("job_id", job.id)
        .order("created_at", { ascending: true });
      if (cancelled) return;
      if (error) {
        report(error, { tags: { source: "JobDetailDialog.viewerApplied" } });
        return;
      }
      const rows = apps ?? [];
      const idx = rows.findIndex((a) => a.helper_id === viewerUserId);
      setViewerAppPosition(idx >= 0 ? idx + 1 : null);
      setViewerApp(idx >= 0 ? { status: rows[idx].status ?? null, closed_reason: rows[idx].closed_reason ?? null } : null);
    })();
    return () => { cancelled = true; };
  }, [guest, job?.id, viewerUserId]);

  // FTU-0351 (review of Q4-49): a crew job has no one helper_id, so a crew member who already joined is read from
  // their own roster row (the job page's onCrew, useJobPage fetchOnCrew). They have the street address already.
  const [viewerOnCrew, setViewerOnCrew] = useState(false);
  useEffect(() => {
    setViewerOnCrew(false);
    if (guest || !job?.id || !job.is_group_job || !viewerUserId || viewerUserId === job.customer_id) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("group_job_helpers")
          .select("id")
          .eq("job_id", job.id)
          .eq("helper_id", viewerUserId)
          .maybeSingle();
        if (error) report(error, { tags: { source: "JobDetailDialog.viewerOnCrew" } });
        if (!cancelled) setViewerOnCrew(!!data);
      } catch (e) {
        // Non-critical: the sheet keeps the "street address comes after you accept" line.
        report(e, { tags: { source: "JobDetailDialog.viewerOnCrew" } });
      }
    })();
    return () => { cancelled = true; };
  }, [guest, job?.id, job?.is_group_job, job?.customer_id, viewerUserId]);

  // Fetch how many completed jobs the current helper has done for this
  // poster. Drives the repeat-customer badge in the poster card —
  // emotional rebooking signal when the relationship has history.
  useEffect(() => {
    if (guest || !job?.customer_id) {
      setRepeatJobs(0);
      return;
    }
    let cancelled = false;
    (async () => {
      const helperId = viewerUserId;
      const posterId = job?.customer_id;
      // No poster means no repeat-work relationship to count.
      if (!helperId || !posterId || cancelled) return;
      const { count, error } = await supabase
        .from("jobs")
        .select("id", { count: "exact", head: true })
        .eq("customer_id", posterId)
        .eq("helper_id", helperId)
        .eq("status", "completed");
      if (error) report(error, { tags: { source: "JobDetailDialog.repeatJobs" } });
      if (!cancelled) setRepeatJobs(count ?? 0);
    })();
    return () => { cancelled = true; };
  }, [guest, job?.customer_id, viewerUserId]);

  // Distance + driving-time estimate for the Where tile. Computed up
  // here (not inside the IIFE below) so the useDrivingTime hook can
  // run at the top level. Falls back to null on either axis when the
  // parish centroid or helpr coords are missing.
  // JOB-153 (12-03): the job's own (rounded, ~0.7 mi) point when the row has it; the parish centre only when not.
  const jobPoint = job?.latitude != null && job?.longitude != null
    ? { lat: job.latitude, lng: job.longitude }
    : getParishCentroid(job?.parish);
  const distMilesForDriving =
    userLat != null && userLng != null && jobPoint
      ? haversineMiles(userLat, userLng, jobPoint.lat, jobPoint.lng)
      : null;
  const drivingMinutes = useDrivingTime(
    userLat,
    userLng,
    jobPoint?.lat ?? null,
    jobPoint?.lng ?? null,
    distMilesForDriving,
  );
  const drivingLabel = drivingMinutes == null
    ? null
    : drivingMinutes < 60
      ? `${drivingMinutes} min drive`
      : `${Math.floor(drivingMinutes / 60)}h ${drivingMinutes % 60}m drive`;

  return {
    descExpanded, setDescExpanded,
    lightboxIndex, setLightboxIndex,
    gridOpenNonce, setGridOpenNonce,
    viewerAppPosition,
    viewerApp,
    viewerUserId,
    viewerOnCrew,
    repeatJobs,
    viewerTier,
    distMilesForDriving,
    drivingLabel,
  };
}
