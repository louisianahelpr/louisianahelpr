import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";
import { ChecklistProgress } from "./ChecklistProgress";
import { takeHomePosterFirstJobPrefetch } from "./homePrefetchTake";
import "@/lib/i18n/enHome";
import { useLanguage } from "@/lib/i18n/language";

/** The poster's side of the first week (UX-5, owner approved 10-29): read from the member's own posted jobs. */
export interface PosterFirstJobState {
  /** Posted at least one job. */
  posted: boolean;
  /** One of their posted jobs has someone hired on it. */
  hired: boolean;
  /** One of their posted jobs is finished (they approved it, or it is completed). */
  finished: boolean;
  /** JOB-216: the newest paid open job, whose applicants "Hire a Helpr" opens. */
  hireJobId?: string;
  /** JOB-216: the booked job "Approve the work" opens. */
  bookedJobId?: string;
}

type FirstJobRow = {
  id?: string | null;
  helper_id: string | null;
  status: string | null;
  poster_completed_at: string | null;
  payment_status?: string | null;
  created_at?: string | null;
};

/** From the member's posted jobs (RLS: "Users can view their own jobs"). Exported for its test. */
/**
 * Design audit area 02 #11 (11-18): "Your first job posted · Next: Hire a Helpr" showed for a member whose every posted
 * job was cancelled. A job that ended without being done (cancelled, expired, closed) does not count as posted here.
 * JOB-216 (audit 12-03): nor does a job never paid for (jobIsUnfundedDraft: owner 09-21, "a job can never be posted if
 * it was never paid"); it is on no Posted list, so the checklist sent the member to a list without it.
 */
const ENDED_UNDONE = new Set(["cancelled", "canceled", "expired", "closed"]);
const neverPaid = (j: FirstJobRow) => (NEVER_PAID_STATUSES as readonly (string | null | undefined)[]).includes(j.payment_status);
export function posterFirstJobState(jobs: FirstJobRow[]): PosterFirstJobState {
  const paid = jobs.filter((j) => !neverPaid(j));
  const newest = (rows: FirstJobRow[]) =>
    [...rows].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))[0]?.id ?? undefined;
  return {
    posted: paid.some((j) => !ENDED_UNDONE.has(j.status ?? "")),
    hired: paid.some((j) => !!j.helper_id),
    finished: paid.some((j) => !!j.poster_completed_at || j.status === "completed"),
    hireJobId: newest(paid.filter((j) => j.status === "open")),
    bookedJobId: newest(paid.filter((j) => !!j.helper_id && !ENDED_UNDONE.has(j.status ?? "") && j.status !== "completed")),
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
          await supabase.from("jobs").select("id, helper_id, status, poster_completed_at, payment_status, created_at").eq("customer_id", userId!).limit(50),
        ) ?? [],
      );
    },
  });
}

export function PosterFirstJobCard({ userId }: { userId: string | undefined }) {
  const navigate = useNavigate();
  const { data } = usePosterFirstJob(userId);
  const { t } = useLanguage();
  if (!data || !data.posted || data.finished) return null;
  const steps = [
    { key: "post", label: t("home.pf.post"), done: true, go: () => navigate("/posts") },
    // JOB-216: each step opens its job, not the generic list.
    { key: "hire", label: t("home.pf.hire"), done: data.hired, go: () => navigate(data.hireJobId ? `/jobs?tab=posted&job=${encodeURIComponent(data.hireJobId)}&applicants=1` : "/posts") },
    { key: "approve", label: t("home.pf.approve"), done: false, go: () => navigate(data.bookedJobId ? `/jobs/${encodeURIComponent(data.bookedJobId)}` : "/posts") },
  ];
  return (
    <section aria-label={t("home.pf.title")} data-testid="poster-first-job" className="liquid-glass p-card flex flex-col gap-1">
      <ChecklistProgress title={t("home.pf.title")} steps={steps} />
    </section>
  );
}
