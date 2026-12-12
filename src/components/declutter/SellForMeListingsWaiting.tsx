/**
 * FTUD-106 (Declutter first-time-user audit 12-11): on a Sell it for me job, the poster was asked to Approve and
 * release before anything pointed them at the listings the Helpr wrote. While the job is on, the card now says how
 * many of this job's listings wait for the poster's OK, links to them (Declutter, Selling), and says plainly that the
 * Helpr's time is paid once the listings are sent, even if some go unused (completion_requires_listings_sent,
 * 20261101034159). Nothing shows for any other job.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { fetchListedForMe, LISTED_FOR_ME_KEY } from "@/lib/declutter/listForSeller";
import { isSellForMeJob, SELL_FOR_ME_LISTINGS_PATH } from "@/lib/declutter/sellForMe";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enListForSeller";

/** How many of the poster's listings waiting for an OK came from this job. */
export function listingsWaitingForJob(rows: readonly { job_id: string }[], jobId: string): number {
  return rows.filter((r) => r.job_id === jobId).length;
}

export function SellForMeListingsWaiting({ job }: { job: { id: string; category?: string | null; poster_completed_at?: string | null } }) {
  useLanguage();
  const on = isSellForMeJob(job.category) && !job.poster_completed_at;
  const listed = useQuery({ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe, enabled: on });
  if (!on) return null;
  const n = listingsWaitingForJob(listed.data ?? [], job.id);
  return (
    <div className="space-y-1 text-ds-13 text-muted-foreground" data-sell-for-me-waiting="">
      {n > 0 && (
        <p>
          {n === 1 ? t("lfs.wait.one") : t("lfs.wait.many", { n })}{" "}
          <Link to={SELL_FOR_ME_LISTINGS_PATH} className="font-semibold text-foreground underline underline-offset-2">{t("lfs.wait.review")}</Link>
        </p>
      )}
      <p>{t("lfs.wait.pay")}</p>
    </div>
  );
}
