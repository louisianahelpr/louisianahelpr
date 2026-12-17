import { useNavigate } from "react-router-dom";
import { ChecklistProgress } from "./ChecklistProgress";
import { usePosterFirstJob } from "./posterFirstJob";
import "@/lib/i18n/enHome";
import { useLanguage } from "@/lib/i18n/language";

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
