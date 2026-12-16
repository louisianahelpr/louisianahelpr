import { Link } from "react-router-dom";
import "@/lib/i18n/enPostJob";
import { t, useLanguage } from "@/lib/i18n/language";

/**
 * Open-job limit notice — surfaced BEFORE the poster starts writing, not after.
 *
 * The cap is enforced in three places and they must agree: the
 * `enforce_open_job_limit` trigger (the real one), `runPreSubmitChecks` in
 * useJobSubmit (a friendlier message on the same rule at submit), and this,
 * which is the only one that fires before any work is done. It used to render
 * only on the form step, so a poster arriving at /post-job picked an intent,
 * opened the wizard and only then learned the answer was no.
 *
 * It says WHICH jobs are in the way by linking to My Posts, because "you have
 * 5 open jobs" without a route to them is a refusal with no next step.
 *
 * JOB-086 (audit 12-03): the shared notice's calm surface (Notice info: card and border, 13px body), not alarm red at
 * 11px. An open job has no Helpr yet, so it can't be "completed": hiring someone or closing one is what frees a slot.
 * Words in enPostJob / es.ts. `tabIndex={-1}`: EntryChoice focuses it when a tile is tapped at the cap.
 */
export function OpenJobLimitNotice({ count = 5 }: { count?: number }) {
  useLanguage();
  return (
    <div
      className="rounded-2xl border border-border bg-card p-4 text-foreground"
      role="status"
      tabIndex={-1}
      data-open-job-limit=""
    >
      <p className="font-sans text-ds-15 font-semibold">{t("postJob.limit.title", { n: count })}</p>
      <p className="mt-1 font-sans text-ds-13 text-muted-foreground">{t("postJob.limit.body")}</p>
      <Link
        to="/posts"
        className="mt-2 inline-flex min-h-[44px] items-center font-sans text-ds-13 font-semibold text-[hsl(var(--bark))] underline underline-offset-2"
      >
        {t("postJob.limit.link")}
      </Link>
    </div>
  );
}
