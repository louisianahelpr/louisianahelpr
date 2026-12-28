import { MapPin, Calendar, BookOpen, Repeat } from "lucide-react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { formatJobDate } from "@/lib/dateUtils";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { CheckoutRepeatsRow } from "./CheckoutRepeatsRow";
import { ReviewMediaRows } from "./ReviewMediaRows";
import "@/lib/i18n/enPostJob";
import "@/lib/i18n/enPostJobMore";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { composeJobAddress } from "@/lib/geocode";
import { formatName } from "@/lib/utils";
import type { ReactNode } from "react";
import type { PostJobScreen } from "./postJobScreens";

/** Q806: CheckoutStep's read-only "Your post at a glance" card, moved out unchanged (a pure move; no money figure here). */
export function CheckoutGlanceCard({
  title, category, categoryLabel, description, streetAddress, city, addrState, zipCode, dateNeeded, dateWindowEnd, startTime,
  isFlexibleSchedule, estimatedHours, isRecurring, whenDate, recurrenceDays, visitCount, seriesEndDate, imagePreviews,
  scopeVideoUrl, specialRequirements, credentialTier = 0, requirePhotoProof = false, crewSize = 1, petCount = 0, petNames,
  isUrgent = false, onEdit, offerToHelperName = null, offerResponseHours = 24, materials = null,
}: {
  /** JPO-08: the "Materials I'll provide" note, public on the post (materialsNoteForPost: null when off or empty). */
  materials?: string | null;
  title: string; category?: string; categoryLabel: string; description: string; streetAddress: string; city: string; addrState: string;
  zipCode: string; dateNeeded: string; dateWindowEnd: string | null; startTime: string; isFlexibleSchedule: boolean;
  estimatedHours: string; isRecurring: boolean; whenDate: string; recurrenceDays: number[]; visitCount: number;
  seriesEndDate: string; imagePreviews: string[]; scopeVideoUrl?: string | null; specialRequirements: string;
  /** FTU-0296: the settings that change who applies, shown when set, so they are checked before paying. */
  credentialTier?: number; requirePhotoProof?: boolean; crewSize?: number; petCount?: number;
  /** FTU-0296: the picked pets' names ("Biscuit") when known; the count shows when they are not. */
  petNames?: string[];
  isUrgent?: boolean;
  /** FTU-0296: each row's label opens the form screen that sets it (CheckoutStepView's step-bar pick). Absent: plain labels. */
  onEdit?: (screen: PostJobScreen) => void;
  /** FTU-0275: a direct offer's Helpr (raw name), or null when the post is open to all; with its first-look hours. */
  offerToHelperName?: string | null;
  offerResponseHours?: number;
}) {
  const { t: tr } = useLanguage();
  const names = (petNames ?? []).filter((n) => n.trim());
  // FTU-0296: a row's label is a link to its form screen when Review can jump there; a plain label otherwise.
  const rowLabel = (screen: PostJobScreen, label: string, className: string, icon?: ReactNode) =>
    onEdit ? (
      <InlineTextButton
        data-glance-edit={screen}
        aria-label={tr("postJob.f.editRow", { row: label })}
        onClick={() => onEdit(screen)}
        className={`${className} -my-3 inline-flex min-h-11 items-center gap-1 text-left font-semibold text-[hsl(var(--bark))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm`}
      >
        {icon}{label}
      </InlineTextButton>
    ) : (
      <span className={`${className} text-muted-foreground flex items-center gap-1`}>{icon}{label}</span>
    );
  const settingRows: Array<{ key: string; screen: PostJobScreen; label: string; value: string }> = [
    // FTU-0275: who gets the job first, and for how long, as the form's DirectOfferBanner says it.
    ...(offerToHelperName !== null
      ? [{
          key: "offer", screen: "details" as const, label: tr("postJob.f.row.offer"),
          value: tr(crewSize > 1 ? (offerResponseHours === 1 ? "postJob.f.offerValueCrewOne" : "postJob.f.offerValueCrew") : offerResponseHours === 1 ? "postJob.f.offerValueOne" : "postJob.f.offerValue", { name: formatName(offerToHelperName, tr("postJob.f.offerThisHelpr")), hours: offerResponseHours }),
        }]
      : []),
    ...(credentialTier >= 3
      ? [{ key: "who", screen: "details" as const, label: tr("postJob.f.row.whoApplies"), value: tr("postJob.f.whoLicensedInsured") }]
      : credentialTier >= 2
        ? [{ key: "who", screen: "details" as const, label: tr("postJob.f.row.whoApplies"), value: tr("postJob.f.whoLicensed") }]
        : []),
    ...(requirePhotoProof ? [{ key: "proof", screen: "details" as const, label: tr("postJob.f.row.photoProof"), value: tr("postJob.f.photoProofRequired") }] : []),
    ...(crewSize > 1 ? [{ key: "crew", screen: "where" as const, label: tr("postJob.f.row.crew"), value: tr("postJob.f.crewN", { n: crewSize }) }] : []),
    ...(petCount > 0
      ? [{
          key: "pets", screen: "where" as const, label: tr("postJob.f.row.pets"),
          // "Pets: Biscuit" when every picked pet's name is known; the count otherwise.
          value: names.length === petCount ? names.join(", ") : petCount === 1 ? tr("postJob.f.onePet") : tr("postJob.f.petsN", { n: petCount }),
        }]
      : []),
    ...(isUrgent ? [{ key: "urgent", screen: "price" as const, label: tr("postJob.f.row.urgent"), value: tr("postJob.f.urgentYes") }] : []),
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
          {rowLabel("details", tr("postJob.f.row.job"), "text-ds-12 w-20 shrink-0 pt-0.5")}
          <div className="flex-1 min-w-0 text-right">
            {/* The whole title: at 320 it was cut ("Mow the front and b…") on the screen meant for checking it. */}
            <p className="text-ds-13 font-semibold text-foreground break-words">{title}</p>
          </div>
        </div>

        {/* Category: its own row, not under the title (owner, 2026-10-01). */}
        <div className="px-4 py-3 flex items-start justify-between gap-3">
          {rowLabel("groups", tr("postJob.f.row.category"), "text-ds-12 w-20 shrink-0 pt-0.5")}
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
            {rowLabel("details", tr("postJob.f.row.details"), "text-ds-12 self-start")}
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
          {rowLabel("where", tr("postJob.f.row.location"), "text-ds-12 self-start", <MapPin className="w-3 h-3" aria-hidden />)}
          <p className="text-ds-13 text-foreground text-left">
            {/* Polish audit 11-27 #44: "Baton Rouge, LA 70808", no comma between state and ZIP (the shared composer). */}
            {composeJobAddress({ streetAddress, city, state: addrState, zipCode })}
          </p>
        </div>

        {/* Date */}
        {dateNeeded && (
          <div className="px-4 py-3 flex items-start gap-3">
            {rowLabel("where", tr("postJob.f.row.when"), "text-ds-12 w-20 shrink-0 pt-0.5", <Calendar className="w-3 h-3" aria-hidden />)}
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
        {isRecurring && <CheckoutRepeatsRow label={rowLabel("where", tr("postJob.f.repeats"), "text-ds-12 w-20 shrink-0 pt-0.5", <Repeat className="w-3 h-3" aria-hidden />)} recurrenceDays={recurrenceDays} visitCount={visitCount} endDate={seriesEndDate} />}

        <ReviewMediaRows imagePreviews={imagePreviews} scopeVideoUrl={scopeVideoUrl} />

        {settingRows.map((r) => (
          <div key={r.key} data-glance-setting={r.key} className="px-4 py-3 flex items-start gap-3">
            {rowLabel(r.screen, r.label, "text-ds-12 w-20 shrink-0 pt-0.5")}
            <p className="flex-1 text-ds-13 text-foreground text-right">{r.value}</p>
          </div>
        ))}

        {/* Special requirements */}
        {/* FTU-1719 (audit 12-16): Notes was a right-aligned value clamped to 2 lines with no way to read the rest.
            Like Details it is a multi-line value, so it sits left-aligned under its label, and Review shows all of it. */}
        {/* JPO-08: the materials note was posted for everyone to read and never shown here. The private one says who sees it. */}
        {materials && (
          <div data-glance-materials="" className="px-4 py-3 flex flex-col gap-1">
            {rowLabel("where", tr("pjm.materials"), "text-ds-12 self-start")}
            <p className="text-ds-13 text-foreground leading-relaxed text-left whitespace-pre-line" style={{ wordBreak: "break-word" }}>
              {materials}
            </p>
          </div>
        )}
        {specialRequirements && (
          <div data-glance-notes="" className="px-4 py-3 flex flex-col gap-1">
            {rowLabel("where", tr("pjm.accessPrivate"), "text-ds-12 self-start")}
            <p className="text-ds-13 text-foreground leading-relaxed text-left whitespace-pre-line" style={{ wordBreak: "break-word" }}>
              {specialRequirements}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
