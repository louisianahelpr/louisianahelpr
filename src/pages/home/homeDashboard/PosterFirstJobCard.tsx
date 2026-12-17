import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { ChecklistProgress } from "./ChecklistProgress";
import { takeHomePosterFirstJobPrefetch } from "./homePrefetchTake";
import "@/lib/i18n/enHome";
import { useLanguage } from "@/lib/i18n/language";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";

/** The poster's side of the first week (UX-5, owner approved 10-29): read from the member's own posted jobs. */
export interface PosterFirstJobState {
  /** Posted at least one job. */
  posted: boolean;
  /** One of their posted jobs has someone hired on it. */
  hired: boolean;
  /** One of their posted jobs is finished (they approved it, or it is completed). */
  finished: boolean;
  /** FTU-0076: their oldest open job with nobody hired yet (where "Pick a Helpr" points), or null. */
  openJobId: string | null;
}

/** From the member's posted jobs (RLS: "Users can view their own jobs"). Exported for its test. */
/**
 * Design audit area 02 #11 (11-18): "Your first job posted · Next: Hire a Helpr" showed for a member whose every posted
 * job was cancelled. A job that ended without being done (cancelled, expired, closed) does not count as posted here.
 */
const ENDED_UNDONE = new Set(["cancelled", "canceled", "expired", "closed"]);
/** FTU-0079: a job whose money never landed (abandoned checkout, failed card) is on no list (owner 09-27): not "posted". */
const NEVER_PAID = new Set<string>(NEVER_PAID_STATUSES);
export function posterFirstJobState(
  rows: { id?: string; created_at?: string | null; helper_id: string | null; status: string | null; poster_completed_at: string | null; payment_status?: string | null }[],
): PosterFirstJobState {
  const jobs = rows.filter((j) => !NEVER_PAID.has(j.payment_status ?? ""));
  const waiting = jobs
    .filter((j) => !!j.id && j.status === "open" && !j.helper_id)
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
  return {
    openJobId: waiting[0]?.id ?? null,
    posted: jobs.some((j) => !ENDED_UNDONE.has(j.status ?? "")),
    hired: jobs.some((j) => !!j.helper_id),
    finished: jobs.some((j) => !!j.poster_completed_at || j.status === "completed"),
  };
}

/**
 * UX-5 (Growth and ops, owner approved 10-29: "First-week checklist on Home for new Helprs and posters"). The Helpr half
 * is FirstJobHome's "Get your first job" (a member with no job history). This is the poster half: a member who has
 * posted a job and has not had one finished yet sees where they are: posted, hired, approved. It leaves once a posted
 * job is finished, and draws nothing while loading, on a failed read, or before a first post (the first-job card covers
 * a newcomer). Never role-based: any member who posted sees it, whatever else they do.
 * Guard: src/test/posterFirstJobCard.test.tsx.
 */
export function usePosterFirstJob(userId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["home", "poster-first-job", userId],
    enabled: !!userId && enabled,
    staleTime: 60_000,
    // Builder 2 (11-15): a cold /home's entry asked these rows already (src/boot/homePrefetch.ts); taken once.
    queryFn: async () => {
      const slot = takeHomePosterFirstJobPrefetch(userId!);
      const pre = slot ? ((await slot) as Parameters<typeof posterFirstJobState>[0] | null) : null;
      if (pre) return posterFirstJobState(pre);
      return posterFirstJobState(
        unwrap(
          await supabase.from("jobs").select("id, created_at, helper_id, status, poster_completed_at, payment_status").eq("customer_id", userId!).limit(50),
        ) ?? [],
      );
    },
  });
}

/**
 * FTU-0076: how many Helprs are waiting on the open job (pending applications). Asked only while the hire step is next
 * and there is an open job; null while loading or on a failed read.
 */
function usePendingApplicants(jobId: string | null) {
  return useQuery({
    queryKey: ["home", "poster-first-job-applicants", jobId],
    enabled: !!jobId,
    staleTime: 60_000,
    queryFn: async () => {
      const r = await supabase.from("applications").select("id", { count: "exact", head: true }).eq("job_id", jobId!).eq("status", "pending");
      return unwrap({ data: r.count, error: r.error, status: r.status }) ?? 0;
    },
  });
}

export function PosterFirstJobCard({ userId }: { userId: string | undefined }) {
  const navigate = useNavigate();
  const { data } = usePosterFirstJob(userId);
  const hireNext = !!data && data.posted && !data.finished && !data.hired;
  const { data: applied } = usePendingApplicants(hireNext ? data!.openJobId : null);
  const { t } = useLanguage();
  if (!data || !data.posted || data.finished) return null;
  // FTU-0076: "Hire a Helpr" with nobody to hire read as something to do now. With no one applied yet the step says to
  // wait and opens the job (plus a way to invite someone); once people have applied it counts them and opens the
  // posted jobs that need the poster.
  const nobodyYet = hireNext && !!data.openJobId && applied === 0;
  const hireStep = hireNext && data.openJobId && typeof applied === "number"
    ? applied > 0
      ? { label: t("home.pf.pick", { n: applied }), go: () => navigate("/jobs?tab=posted&filter=needs_you") }
      : { label: t("home.pf.wait"), go: () => navigate(`/jobs/${data.openJobId}`) }
    : { label: t("home.pf.hire"), go: () => navigate("/posts") };
  const steps = [
    { key: "post", label: t("home.pf.post"), done: true, go: () => navigate("/posts") },
    { key: "hire", label: hireStep.label, done: data.hired, go: hireStep.go },
    { key: "approve", label: t("home.pf.approve"), done: false, go: () => navigate("/posts") },
  ];
  return (
    <section aria-label={t("home.pf.title")} data-testid="poster-first-job" className="liquid-glass p-card flex flex-col gap-1">
      <ChecklistProgress title={t("home.pf.title")} steps={steps} />
      {nobodyYet && (
        <Link to="/helprs" className="link-standard text-ds-13 inline-flex items-center min-h-11 self-start" data-poster-first-invite="">
          {t("home.pf.invite")}
        </Link>
      )}
    </section>
  );
}
