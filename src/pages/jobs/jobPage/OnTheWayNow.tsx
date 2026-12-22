/**
 * "Yusef is on the way · since 8:51 AM", ABOVE the tracker on the poster's job page (owner 2026-11-01), with a small map
 * of where he is.
 *
 * The time is jobs.helper_on_the_way_at in the job's local (Louisiana) time. The map is the same one the Posted card
 * draws (TrackingMap) off the same job_tracking row the Helpr's en-route watch writes (enRouteLocation.ts ->
 * JobTracking's position update): no new read rule, the row's RLS is the job's two parties. Shown only to the poster,
 * only while the Helpr is on the way (set off, not arrived, job not finished). No position yet (or the job has no
 * point): no map and no empty box, the line alone.
 *
 * ARRIVED (owner 2026-11-01 9:36 and 9:40 AM): "Yusef arrived · 9:04 AM" (jobs.helper_arrived_at) and the same Apple
 * map, with the job's pin and where he was when he tapped Arrived (the job_tracking row's point, which his arrival
 * write stamps; it moves on if he is still sharing), so a poster who is not there can see he is. No GPS text line
 * (owner: "I just need the Apple map view"). Shown until the work is under way.
 *
 * Guard: src/pages/jobs/jobPage/JobPage.test.tsx ("the poster's Helpr is on the way", "the poster's Helpr arrived").
 */
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchOnTheWayPosition } from "./onTheWayPosition";
import type { JobPageRow } from "./useJobPage";
import { useLastSeen } from "@/components/tracker/useLastSeen";
import "@/lib/i18n/enJobLines";
import "@/lib/i18n/enTracker";
import { t } from "@/lib/i18n/language";

const TrackingMap = lazy(() => import("@/components/TrackingMap").then((m) => ({ default: m.TrackingMap })));

/** "8:51 AM" in Louisiana time, the job's own clock. */
const TZ = "America/Chicago";
const laDay = (d: Date) => d.toLocaleDateString("en-US", { timeZone: TZ, year: "numeric", month: "short", day: "numeric" });
/** "12:28 PM" today; "Mon, Nov 9 at 12:28 PM" on any other day (audit 11-10 W2 F283: a bare yesterday's time read as an hour ago). */
export function onTheWaySince(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const clock = d.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  if (laDay(d) === laDay(now)) return clock;
  const day = d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
  return `${day} at ${clock}`;
}

/** The poster sees this block: set off, not arrived, the job still live. */
function showsOnTheWay(job: Pick<JobPageRow, "helper_on_the_way_at" | "helper_arrived_at" | "status">): boolean {
  return !!job.helper_on_the_way_at && !job.helper_arrived_at && (job.status === "accepted" || job.status === "in_progress");
}

type NowJob = Pick<JobPageRow, "helper_on_the_way_at" | "helper_arrived_at" | "helper_completed_at" | "poster_confirmed_working_at" | "status">;

/** The poster sees the arrived block: he tapped Arrived, the work has not started, the job is still live. */
function showsArrived(job: NowJob, trackingStatus: string | null = null): boolean {
  return !!job.helper_arrived_at && !job.helper_completed_at && !job.poster_confirmed_working_at
    && trackingStatus !== "working" && trackingStatus !== "done"
    && (job.status === "accepted" || job.status === "in_progress");
}

/** The on-the-way or arrived block shows (the tracker then leaves out its own "next" line). */
export function showsNow(job: NowJob, trackingStatus: string | null = null): boolean {
  return showsOnTheWay(job) || showsArrived(job, trackingStatus);
}

/**
 * JOB-268 (deep audit 12-03): `back` = a SET continue day. The job page hands in the day's job (jobOnContinueDay), so
 * day 1's stamps count only once the tracking row reaches them, and the lines say "on the way back" with no time: the
 * jobs row keeps day 1's stamps, so its clock would be the first day's.
 */
export function OnTheWayNow({ job, helperFirst, trackingStatus = null, back = false }: { job: JobPageRow; helperFirst: string | null; trackingStatus?: string | null; back?: boolean }) {
  const arrived = showsArrived(job, trackingStatus);
  const on = showsOnTheWay(job) || arrived;
  const pos = useQuery({
    queryKey: ["job-page", "on-the-way-position", job.id],
    queryFn: () => fetchOnTheWayPosition(job.id),
    enabled: on,
    // The Helpr's watch writes a new point as he drives; the poster's map follows it while the block shows.
    refetchInterval: on ? 30_000 : false,
  });
  const seen = useLastSeen(on && !arrived ? pos.data : null);
  if (!on) return null;
  const p = pos.data;
  const name = helperFirst ?? t("jl.yourHelpr");
  const mapped = p != null && (arrived ? p.status === "arrived" : p.status === "on_the_way") && p.latitude != null && p.longitude != null && job.latitude != null && job.longitude != null;
  return (
    <section aria-label={arrived ? "Arrived" : "On the way"} data-on-the-way={arrived ? undefined : ""} data-arrived-now={arrived ? "" : undefined} className="space-y-2">
      {arrived && job.helper_arrived_at ? (
        <p className="text-ds-16 font-semibold text-foreground">
          {t(back ? "jl.nowArrivedBack" : "jl.nowArrived", { name })} {!back && <span className="font-normal text-muted-foreground">· {onTheWaySince(job.helper_arrived_at)}</span>}
        </p>
      ) : job.helper_on_the_way_at ? (
        <>
          <p className="text-ds-16 font-semibold text-foreground">
            {t(back ? "jl.nowOnWayBack" : "jl.nowOnWay", { name })} {!back && <span className="font-normal text-muted-foreground">· {t("jl.nowSince", { when: onTheWaySince(job.helper_on_the_way_at) })}</span>}
          </p>
          <p className="text-ds-13 text-muted-foreground">{t("jl.nowConfirmNote")}</p>
        </>
      ) : null}
      {/* JOB-256 (12-03): on the way, the tracking row read, and no position on it: say why there is no map. */}
      {!arrived && job.helper_on_the_way_at && pos.isSuccess && (p == null || p.latitude == null || p.longitude == null) && (
        <p data-not-sharing="" className="text-ds-13 text-muted-foreground">{t("jl.nowNotSharing", { name })}</p>
      )}
      {/* JOB-259: the phone stopped sending: the map keeps the last point, and this says how old it is. */}
      {seen && mapped && <p data-last-seen="" className="text-ds-13 text-muted-foreground">{t(seen.key, { n: seen.n })}</p>}
      {mapped && (
        <div data-on-the-way-map="" className="overflow-hidden rounded-2xl">
          <Suspense fallback={null}>
            <TrackingMap helperLat={p.latitude!} helperLng={p.longitude!} destLat={job.latitude!} destLng={job.longitude!} helperLive={!arrived && !seen} />
          </Suspense>
        </div>
      )}
    </section>
  );
}
