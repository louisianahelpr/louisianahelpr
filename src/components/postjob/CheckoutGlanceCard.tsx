import { MapPin, Calendar, BookOpen } from "lucide-react";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { formatJobDate } from "@/lib/dateUtils";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { CheckoutRepeatsRow } from "./CheckoutRepeatsRow";
import { ReviewMediaRows } from "./ReviewMediaRows";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { composeJobAddress } from "@/lib/geocode";

/** Q806: CheckoutStep's read-only "Your post at a glance" card, moved out unchanged (a pure move; no money figure here). */
export function CheckoutGlanceCard({
  title, category, categoryLabel, description, streetAddress, city, addrState, zipCode, dateNeeded, dateWindowEnd, startTime,
  isFlexibleSchedule, estimatedHours, isRecurring, whenDate, recurrenceDays, visitCount, seriesEndDate, imagePreviews,
  scopeVideoUrl, specialRequirements, credentialTier = 0, requirePhotoProof = false, crewSize = 1, petCount = 0,
}: {
  title: string; category?: string; categoryLabel: string; description: string; streetAddress: string; city: string; addrState: string;
  zipCode: string; dateNeeded: string; dateWindowEnd: string | null; startTime: string; isFlexibleSchedule: boolean;
  estimatedHours: string; isRecurring: boolean; whenDate: string; recurrenceDays: number[]; visitCount: number;
  seriesEndDate: string; imagePreviews: string[]; scopeVideoUrl?: string | null; specialRequirements: string;
  /** FTU-0296: the settings that change who applies, shown when set, so they are checked before paying. */
  credentialTier?: number; requirePhotoProof?: boolean; crewSize?: number; petCount?: number;
}) {
  const { t: tr } = useLanguage();
  const settingRows: Array<{ key: string; label: string; value: string }> = [
    ...(credentialTier >= 3
      ? [{ key: "who", label: tr("postJob.f.row.whoApplies"), value: tr("postJob.f.whoLicensedInsured") }]
      : credentialTier >= 2
        ? [{ key: "who", label: tr("postJob.f.row.whoApplies"), value: tr("postJob.f.whoLicensed") }]
        : []),
    ...(requirePhotoProof ? [{ key: "proof", label: tr("postJob.f.row.photoProof"), value: tr("postJob.f.photoProofRequired") }] : []),
    ...(crewSize > 1 ? [{ key: "crew", label: tr("postJob.f.row.crew"), value: tr("postJob.f.crewN", { n: crewSize }) }] : []),
    ...(petCount > 0
      ? [{ key: "pets", label: tr("postJob.f.row.pets"), value: petCount === 1 ? tr("postJob.f.onePet") : tr("postJob.f.petsN", { n: petCount }) }]
      : []),
  ];
  return (
    /* ── Review & Post summary card ─────────────────────────────
        A clean read-only summary of everything the poster set. Shows
        the key fields at a glance so they can catch mistakes before
        committing to payment. The fee breakdown shows both sides:
        "You pay $X · Helper earns $Y" for full transparency.

        Type sizes here are one step up from the rest of the sheet (L6): the
        whole purpose of this card is catching a mistake before paying, and
        the street address a stranger will be sent to was rendering at the
        same size as a legal footnote. */
    <div className="rounded-ds-md liquid-glass overflow-hidden">
      <div
        className="px-4 py-2.5 flex items-center gap-2 border-b border-border"
        style={{ background: "hsl(var(--bark) / 0.04)" }}
      >
        <BookOpen className="w-3.5 h-3.5 shrink-0" style={{ color: "hsl(var(--bark))" }} />
        <p
          className="text-ds-10 uppercase tracking-wide font-semibold"
          style={{ color: "hsl(var(--bark))" }}
        >
          {tr("postJob.f.glance")}
        </p>
      </div>
      <div className="divide-y divide-border">
        {/* Title */}
        <div className="px-4 py-3 flex items-start justify-between gap-3">
          <span className="text-ds-12 text-muted-foreground w-20 shrink-0 pt-0.5">{tr("postJob.f.row.job")}</span>
          <div className="flex-1 min-w-0 text-right">
            <p className="text-ds-13 font-semibold text-foreground truncate">{title}</p>
          </div>
        </div>

        {/* Category: its own row, not under the title (owner, 2026-10-01). */}
        <div className="px-4 py-3 flex items-start justify-between gap-3">
          <span className="text-ds-12 text-muted-foreground w-20 shrink-0 pt-0.5">{tr("postJob.f.row.category")}</span>
          <div className="flex-1 min-w-0 text-right">
            <span
              className="inline-block px-2 py-0.5 rounded-full text-ds-10 font-semibold capitalize"
              style={{
                background: "hsl(var(--bark) / 0.09)",
                color: "hsl(var(--bark))",
              }}
            >
              {/* Audit 12-1 High #4: the jc.* word in Spanish ("Limpieza"), the English label otherwise. */}
              {category ? wordInLang(`jc.${category}`, categoryLabel) : categoryLabel}
            </span>
          </div>
        </div>

        {/* Description (3 lines). Design audit r2 #8: a multi-line value (Details, Location) sits left-aligned under
            its label; the one-line values stay right-aligned beside theirs. */}
        {description && (
          <div className="px-4 py-3 flex flex-col gap-1">
            <span className="text-ds-12 text-muted-foreground">{tr("postJob.f.row.details")}</span>
            <p
              className="text-ds-13 text-foreground leading-relaxed line-clamp-3 text-left"
              style={{ wordBreak: "break-word" }}
            >
              {description}
            </p>
          </div>
        )}

        {/* No money row here (audit 11-01 JA-45): the summary's "Total" printed the same figure the Payment
            breakdown's Total prints below. The total is said once, in the breakdown, with the series / crew
            lines under it. */}

        {/* Location — full street address (the poster's own job, so
            showing the complete address once at checkout is fine). No parish
            suffix (owner, 2026-10-01: "no need to show ... any parish"). */}
        <div className="px-4 py-3 flex flex-col gap-1">
          <span className="text-ds-12 text-muted-foreground flex items-center gap-1">
            <MapPin className="w-3 h-3" />{tr("postJob.f.row.location")}
          </span>
          <p className="text-ds-13 text-foreground text-left">
            {/* Polish audit 11-27 #44: "Baton Rouge, LA 70808", no comma between state and ZIP (the shared composer). */}
            {composeJobAddress({ streetAddress, city, state: addrState, zipCode })}
          </p>
        </div>

        {/* Date */}
        {dateNeeded && (
          <div className="px-4 py-3 flex items-start gap-3">
            <span className="text-ds-12 text-muted-foreground w-20 shrink-0 pt-0.5 flex items-center gap-1">
              <Calendar className="w-3 h-3" />{tr("postJob.f.row.when")}
            </span>
            <p className="flex-1 text-ds-13 text-foreground text-right">
              {isRecurring ? formatJobDate(whenDate) : jobDayLabel({ date_needed: whenDate, date_window_end: dateWindowEnd })}
              {/* Routed through the ONE rule (src/lib/jobDate.ts) so this
                  summary never disagrees with the card or detail sheet. It
                  once swallowed a real start time when Flexible was also
                  ticked; now the hour prints, then the flexibility note. */}
              {(() => {
                const timeLabel = jobStartTimeLabel(startTime, isFlexibleSchedule);
                // Both facts are true when a poster picks an hour AND ticks
                // Flexible, so both print. One expression, so the whole
                // "when" suffix has exactly one place it can be wrong.
                // The ONE rule now prints both itself ("2:00 PM · Flexible", owner 2026-10-23).
                return timeLabel ? ` · ${timeLabel}` : "";
              })()}
              {estimatedHours ? ` · ${estimatedHours}h est.` : ""}
            </p>
          </div>
        )}

        {/* Recurring schedule: the days and the visit count (CheckoutRepeatsRow). */}
        {isRecurring && <CheckoutRepeatsRow recurrenceDays={recurrenceDays} visitCount={visitCount} endDate={seriesEndDate} />}

        <ReviewMediaRows imagePreviews={imagePreviews} scopeVideoUrl={scopeVideoUrl} />

        {settingRows.map((r) => (
          <div key={r.key} data-glance-setting={r.key} className="px-4 py-3 flex items-start gap-3">
            <span className="text-ds-12 text-muted-foreground w-20 shrink-0 pt-0.5">{r.label}</span>
            <p className="flex-1 text-ds-13 text-foreground text-right">{r.value}</p>
          </div>
        ))}

        {/* Special requirements */}
        {specialRequirements && (
          <div className="px-4 py-3 flex items-start gap-3">
            <span className="text-ds-12 text-muted-foreground w-20 shrink-0 pt-0.5">{tr("postJob.f.row.notes")}</span>
            <p className="flex-1 text-ds-13 text-foreground text-right line-clamp-2">
              {specialRequirements}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
