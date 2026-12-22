import "@/lib/i18n/enJobCard";
import { Fragment, type ReactNode } from "react";
import { rowPhrase, useLanguage } from "@/lib/i18n/language";
import { FLEXIBLE_TIME_LABEL } from "@/lib/jobDate";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { formatPrice } from "@/lib/format";
import { openCrewSpots } from "@/components/job-card/JobHelprsChip";
import { JOB_CARD_TITLE_ROW, JOB_ROW_BODY, JOB_ROW_META, JOB_ROW_TITLE } from "@/components/job/cardGeometry";
import { JobCardRepeatChip } from "./JobCardRepeatChip";
import { useIsNewJob } from "./newSinceContext";
import type { JobCardProps } from "./jobCardProps";

/**
 * The Browse feed's row (owner 2026-12-21, "Quiet list"): the title and its price, then ONE grey line of words:
 * "Baton Rouge · Wed, Dec 30 · 7:30 AM". The line wraps; it never cuts a town, a day or a time.
 * Only what someone needs to decide is added after those three, as plain words and only when it applies: how far
 * (a location is on), a crew's size or open spots, a repeating job, Urgent, Boosted, Recommended (a member's picks
 * are sorted first, and this word says why), and the last-hours countdown.
 * The category, the poster and the small icons are on the job's own page.
 * The server-drawn first paint (src/lib/browseShellCards.mjs) uses the same classes.
 * Guard: src/test/quietJobRows1221.test.tsx.
 */
export function JobQuietRow({ job, recommended, town, distance, timeLabel, expiry, price }: {
  job: JobCardProps["job"];
  recommended: boolean;
  town: string;
  /** `text` is drawn, `spoken` is read aloud. */
  distance: { text: string; spoken: string } | null;
  timeLabel: string | null;
  expiry: { text: string; soon: boolean } | null;
  price: ReactNode;
}) {
  const { t } = useLanguage();
  const isNew = useIsNewJob(job);
  const bonus = Number(job.urgent_fee ?? 0);
  const crew = job.is_group_job && job.helpers_needed && job.helpers_needed > 0 ? job.helpers_needed : 2;
  const open = openCrewSpots(crew, job.crew_spots_open);

  const parts: { key: string; node: ReactNode }[] = [{ key: "town", node: <span className="break-words" data-meta-town="">{town}</span> }];
  if (job.date_needed) parts.push({ key: "day", node: rowPhrase(jobDayLabel(job)) });
  if (timeLabel) parts.push({ key: "time", node: <span data-meta-time="">{rowPhrase(timeLabel)}</span> });
  else if (!job.date_needed) parts.push({ key: "time", node: rowPhrase(FLEXIBLE_TIME_LABEL) });
  if (distance) {
    parts.push({ key: "distance", node: <span role="img" aria-label={rowPhrase(distance.spoken)}>{distance.text}</span> });
  }
  if (job.is_group_job) {
    parts.push({
      key: "crew",
      node: open != null
        ? <>{rowPhrase(`${open} spot${open === 1 ? "" : "s"} open`)}<span className="sr-only">{rowPhrase(` on a crew of ${crew}`)}</span></>
        : <>{`${crew} Helprs`}<span className="sr-only">{rowPhrase(" needed")}</span></>,
    });
  }
  if (job.is_recurring) parts.push({ key: "repeat", node: <JobCardRepeatChip job={job} /> });
  // Opened from a saved search: one of the jobs its "N new" counted.
  if (isNew) {
    parts.push({ key: "new", node: <span data-job-new="" title={t("jobCard.newWhy")} className="font-semibold text-foreground">{t("jobCard.new")}</span> });
  }
  if (job.is_urgent) {
    parts.push({
      key: "urgent",
      node: (
        // The bonus is in the spoken name only (owner 2026-08-30: "+$10 Urgent" read as on top of the budget).
        <span data-job-badge="urgent" className="font-semibold text-foreground" role={bonus > 0 ? "img" : undefined}
          aria-label={bonus > 0 ? rowPhrase(`Urgent, $${formatPrice(bonus)} bonus`) : undefined}>
          {t("jobCard.urgent")}
        </span>
      ),
    });
  }
  // A paid placement always says so.
  if (job.isBoosted) parts.push({ key: "boosted", node: <span data-job-badge="boosted">{t("jobCard.boosted")}</span> });
  if (recommended) {
    parts.push({ key: "recommended", node: <span data-job-badge="recommended" role="img" aria-label={t("jobCard.recommendedWhy")}>{t("jobCard.recommended")}</span> });
  }
  if (expiry) {
    parts.push({
      key: "expiry",
      node: <span data-testid="job-card-countdown-slot" className={expiry.soon ? "font-medium text-destructive-ink" : undefined}>{rowPhrase(expiry.text)}</span>,
    });
  }

  return (
    <div className={JOB_ROW_BODY}>
      <div className={JOB_CARD_TITLE_ROW}>
        {/* h2: these rows sit directly under the page's h1. The whole title shows, however long. */}
        <h2 className={JOB_ROW_TITLE}>{job.title}</h2>
        {price}
      </div>
      <p className={JOB_ROW_META} data-job-row-meta="">
        {parts.map(({ key, node }, i) => (
          <Fragment key={key}>
            {/* The dot stays with the words before it, so no line ever starts with one. */}
            <span className={key === "town" ? undefined : "whitespace-nowrap"}>
              {node}
              {i < parts.length - 1 && <span aria-hidden="true">{" ·"}</span>}
            </span>
            {i < parts.length - 1 ? " " : null}
          </Fragment>
        ))}
      </p>
    </div>
  );
}
