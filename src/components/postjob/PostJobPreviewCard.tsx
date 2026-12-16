import { jobCategoryLabel } from "@/lib/jobCategories";
import { sentenceCaseLabel } from "@/lib/jobCategoryGroups";
import { formatPriceExact } from "@/lib/format";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { GROUP_JOBS_ENABLED } from "@/lib/groupJobs";
import "@/lib/i18n/enJobCard";

interface Props {
  title: string;
  category: string;
  /** The poster's first photo (a blob preview URL), if any. */
  photo?: string;
  /** The job price the poster set; hidden at 0. */
  budget: number;
  /** JOB-077: the town, day and time and the tags Browse shows, once the poster has set them (When comes before Budget). */
  details?: PreviewDetails;
}

/** What When and where set, read by the preview the way a Browse card reads the job row. */
export interface PreviewDetails {
  city?: string;
  dateNeeded?: string;
  dateWindowEnd?: string | null;
  startTime?: string;
  isFlexibleSchedule?: boolean;
  isUrgent?: boolean;
  isGroupJob?: boolean;
  helpersNeeded?: string | number;
  isRecurring?: boolean;
}

/** The preview's details from the post form's own fields (FormStep and Review pass the form). */
export function previewDetailsOf(f: PreviewDetails & { dateWindowEnd?: string | null }): PreviewDetails {
  return {
    city: f.city, dateNeeded: f.dateNeeded, dateWindowEnd: f.dateWindowEnd, startTime: f.startTime,
    isFlexibleSchedule: f.isFlexibleSchedule, isUrgent: f.isUrgent, isGroupJob: f.isGroupJob,
    helpersNeeded: f.helpersNeeded, isRecurring: f.isRecurring,
  };
}

/** The meta line ("Lafayette · Sat, Dec 19 · 9:00 AM") and the tags, from what is set so far. */
export function previewMeta(d: PreviewDetails | undefined): { line: string; tags: Array<"urgent" | "crew" | "repeats"> } {
  if (!d) return { line: "", tags: [] };
  const day = jobDayLabel({ date_needed: d.dateNeeded || null, date_window_end: d.dateWindowEnd ?? null });
  const time = d.dateNeeded ? jobStartTimeLabel(d.startTime || null, d.isFlexibleSchedule) : null;
  const line = [d.city?.trim(), day, time].filter(Boolean).join(" · ");
  const tags: Array<"urgent" | "crew" | "repeats"> = [];
  if (d.isUrgent) tags.push("urgent");
  if (GROUP_JOBS_ENABLED && d.isGroupJob && Number(d.helpersNeeded) > 1) tags.push("crew");
  if (d.isRecurring) tags.push("repeats");
  return { line, tags };
}

/**
 * "How your post will look" (board 3; was "What Helprs will see" until the owner's 2026-10-25 price pick: the figure is the poster's own price): the card as it will read in Browse, built
 * only from what the poster has entered so far. JOB-077: When and where comes before Budget (owner 11-20), so the
 * town, day, time and the Urgent / Crew / Repeats tags show as Browse shows them. With no photo there is no photo area at all
 * (owner, 2026-10-21), matching every surface a Helpr sees. The price is the job price the poster set,
 * never the Helpr's take-home (owner rule, checkoutNoHelperPayLine).
 */
export function PostJobPreviewCard({ title, category, photo, budget, details }: Props) {
  const { t } = useLanguage(); // audit 12-1 High #4: the preview reads the member's language
  const meta = previewMeta(details);
  return (
    <section aria-label={t("postJob.preview.head")} className="space-y-2.5">
      <h3 className="font-sans text-ds-12 font-semibold text-muted-foreground">{t("postJob.preview.head")}</h3>
      <div className="overflow-hidden rounded-ds-lg bg-card">
        {/* A real photo or nothing, exactly like Browse (JobCardHeroBand), the quick view and the job page. */}
        {photo && (
          <div className="aspect-[16/10] bg-muted" data-preview-photo="">
            <img src={photo} alt="" className="h-full w-full object-cover" />
          </div>
        )}
        <div className="flex items-start justify-between gap-3 p-4">
          <div className="min-w-0 space-y-1">
            {category && (
              <p className="font-sans text-ds-12 font-semibold text-primary">{wordInLang(`jc.${category}`, sentenceCaseLabel(jobCategoryLabel(category)))}</p>
            )}
            <p className="line-clamp-2 font-sans text-ds-17 font-bold text-foreground">{title.trim() || t("postJob.preview.noTitle")}</p>
            {meta.line && <p className="font-sans text-ds-13 text-muted-foreground" data-preview-meta="">{meta.line}</p>}
            {meta.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1" data-preview-tags="">
                {meta.tags.map((tag) => (
                  <span key={tag} className="rounded-full bg-muted px-2 py-0.5 font-sans text-ds-12 font-semibold text-foreground">
                    {tag === "urgent" ? t("jobCard.urgent") : tag === "crew" ? t("postJob.preview.crew", { n: Number(details?.helpersNeeded) }) : t("postJob.preview.repeats")}
                  </span>
                ))}
              </div>
            )}
          </div>
          {budget > 0 && (
            <span
              className="shrink-0 rounded-full px-3 py-1 font-sans text-ds-15 font-bold tabular-nums"
              style={{ color: "hsl(var(--burnt-sienna))", background: "hsl(var(--burnt-sienna) / 0.10)" }}
            >
              ${formatPriceExact(budget)}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
