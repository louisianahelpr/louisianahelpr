import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { ChecklistProgress } from "./ChecklistProgress";
import { usePosterFirstJob } from "./posterFirstJob";
import "@/lib/i18n/enHome";
import { useLanguage } from "@/lib/i18n/language";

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
  // wait and opens the job (plus a way to invite someone); once people have applied it counts them and opens that job's
  // applicants (JOB-216: each step opens its job, not the generic list).
  const nobodyYet = hireNext && !!data.openJobId && applied === 0;
  const hireStep = hireNext && data.openJobId && typeof applied === "number"
    ? applied > 0
      ? { label: t("home.pf.pick", { n: applied }), go: () => navigate(`/jobs?tab=posted&job=${encodeURIComponent(data.openJobId!)}&applicants=1`) }
      : { label: t("home.pf.wait"), go: () => navigate(`/jobs/${encodeURIComponent(data.openJobId!)}`) }
    : { label: t("home.pf.hire"), go: () => navigate(data.hireJobId ? `/jobs?tab=posted&job=${encodeURIComponent(data.hireJobId)}&applicants=1` : "/posts") };
  const steps = [
    { key: "post", label: t("home.pf.post"), done: true, go: () => navigate("/posts") },
    // JOB-216: each step opens its job, not the generic list.
    { key: "hire", label: hireStep.label, done: data.hired, go: hireStep.go },
    { key: "approve", label: t("home.pf.approve"), done: false, go: () => navigate(data.bookedJobId ? `/jobs/${encodeURIComponent(data.bookedJobId)}` : "/posts") },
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
