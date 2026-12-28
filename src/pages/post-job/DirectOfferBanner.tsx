import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { X, UserCheck } from "lucide-react";
import { OFFER_RESPONSE_WINDOWS, offerWindowLabel } from "@/lib/offerResponseWindow";
import { jobOfferCutoff } from "@/lib/offerDeadline";
import { formatName } from "@/lib/utils";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

/** "24 hours" / "24 horas": the window in the poster's language (the Hire sheet's own words, jp.hire.hour1 / hoursN). */
function windowWords(hours: number): string {
  return hours === 1 ? wordInLang("jp.hire.hour1", offerWindowLabel(1)) : wordInLang("jp.hire.hoursN", offerWindowLabel(hours), { n: hours });
}
import { posterIdFirstLine, usePosterIdComesFirst } from "@/lib/posterIdAtOffer";

interface DirectOfferBannerProps {
  offerToHelperName: string;
  onCancel: () => void;
  /** Hours the offer is held for this helpr before the job opens to everyone. */
  responseHours: number;
  onResponseHoursChange: (hours: number) => void;
  /** JOB-185: the job's day and start. The server cuts the window at the start (restart_direct_offer_clock_on_funding,
   *  LEAST(.., job_offer_cutoff)), so a window that runs past it is not listed and the sentence names the start. */
  dateNeeded?: string | null;
  startTime?: string | null;
  /** JPO-16: a crew job. The offer holds one of its spots; the others are open to everyone at once (20261228081332). */
  crew?: boolean;
  /** For tests: the instant the windows are measured from. */
  now?: number;
}

/**
 * JOB-185 (audit 12-03): the windows that end before the job's start, as the server will apply them. When the start
 * cuts any of them off, the banner says "until it starts" instead of promising hours the Helpr never gets.
 */
export function directOfferWindows(dateNeeded: string | null | undefined, startTime: string | null | undefined, now = Date.now(), locale = "en-US") {
  const cutoff = dateNeeded ? jobOfferCutoff(dateNeeded, startTime ?? null) : null;
  const hoursLeft = cutoff ? (cutoff.getTime() - now) / 3_600_000 : Infinity;
  const fit = OFFER_RESPONSE_WINDOWS.filter((o) => Number(o.value) < hoursLeft);
  const startLabel = cutoff
    ? cutoff.toLocaleString(locale, { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })
    : null;
  return { fit: fit.length ? fit : OFFER_RESPONSE_WINDOWS.slice(0, 1), hoursLeft, startLabel };
}

/**
 * Shown when the poster arrives via /post-job?offerTo=<helperId> — the
 * task is pre-targeted to a saved helpr who gets a head start.
 *
 * The length of that head start is the poster's call. It used to be hardcoded
 * to 24 hours (in jobSubmitHelpers) with this banner simply asserting "24
 * hours" as a fact — even though the accept-an-application flow has offered a
 * 1/2/4/8/12/24/48h picker all along, and `auto-expire-jobs` documents the
 * direct-offer window as poster-chosen too. A same-day job routed to one
 * person for a full day before anyone else can see it is the case that made
 * this matter.
 */
export function DirectOfferBanner({
  offerToHelperName,
  onCancel,
  responseHours,
  onResponseHoursChange,
  dateNeeded,
  startTime,
  crew = false,
  now,
}: DirectOfferBannerProps) {
  // "First L." (owner 2026-10-21: never a member's last name); formatName is
  // a no-op on a name already in that form.
  // The raw full name (useJobFormEffects stores it unformatted): formatted here once. A profile with no name reads
  // "this Helpr" (audit 11-21, P2: it read "this H." when the name was formatted twice, and "your saved Helpr" was
  // wrong for an offer from a public profile the poster never saved).
  const name = formatName(offerToHelperName, "this Helpr");
  // JOB-178 (fix queue 1203 Q4-58): the whole banner in the poster's language, not a Spanish title over English lines.
  const { lang } = useLanguage();
  const { fit, hoursLeft, startLabel } = directOfferWindows(dateNeeded, startTime, now, lang === "es" ? "es-US" : "en-US");
  // The server's own LEAST(chosen, start): a window past the start runs only until the start.
  const cutByStart = responseHours >= hoursLeft && !!startLabel;
  const windows = cutByStart && !fit.some((o) => Number(o.value) === responseHours)
    ? [...fit, { value: String(responseHours), label: wordInLang("jp.hire.untilStarts", `Until it starts, ${startLabel}`, { when: startLabel ?? "" }), until: true }]
    : fit;
  // FTU-0753: a post that names a Helpr is an offer, and an unverified poster's offer waits on the ID check. Say so
  // here, before every step is filled, not only at the last tap. Shown only while the check is on and still owed.
  const idFirst = usePosterIdComesFirst(true);
  return (
    // Spec v2 rebuild (audit 2026-10-21): the one card, sentence case. It was a
    // thick olive-bordered tinted box titled "Direct Offer to …".
    <div className="rounded-[20px] liquid-glass p-card space-y-3">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-[hsl(var(--bark)/0.12)] flex items-center justify-center shrink-0">
          <UserCheck className="w-5 h-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0 break-words">
          <p className="text-ds-15 font-semibold text-foreground">
            {wordInLang("pub.offerBanner.title", `Offering this job to ${name}`, { name })}
          </p>
          <p className="text-ds-13 text-muted-foreground">
            {crew
              ? cutByStart
                ? wordInLang("pub.offerBanner.bodyCrewUntilStart", `They’ll have until it starts (${startLabel}) to accept one spot on your crew. Every other spot is open to all Helprs right away.`, { when: startLabel ?? "" })
                : wordInLang("pub.offerBanner.bodyCrew", `They’ll have ${windowWords(responseHours)} to accept one spot on your crew. Every other spot is open to all Helprs right away.`, { window: windowWords(responseHours) })
              : cutByStart
              ? wordInLang("pub.offerBanner.bodyUntilStart", `They’ll have until it starts (${startLabel}) to accept before this job opens to all Helprs.`, { when: startLabel ?? "" })
              : wordInLang("pub.offerBanner.body", `They’ll have ${windowWords(responseHours)} to accept before this job opens to all Helprs.`, { window: windowWords(responseHours) })}
          </p>
          {idFirst && <p data-direct-offer-id-first="" className="text-ds-13 text-muted-foreground mt-1">{posterIdFirstLine()}</p>}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onCancel}
          className="ctl-exit h-10 w-10 shrink-0"
          // JOB-182: the one name for it, "offer ... a job" (Jobs small call Q22).
          aria-label={wordInLang("pub.offerBanner.cancel", `Stop offering this job to ${name}`, { name })}
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex items-center gap-3">
        <Label
          htmlFor="direct-offer-window"
          className="text-ds-13 text-muted-foreground shrink-0"
        >
          {wordInLang("pub.offerBanner.firstLook", "Time to accept")}
        </Label>
        <Select
          value={String(responseHours)}
          onValueChange={(v) => onResponseHoursChange(parseInt(v, 10))}
        >
          <SelectTrigger id="direct-offer-window" className="h-11 flex-1 min-w-0 rounded-[14px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {windows.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {"until" in o ? o.label : windowWords(Number(o.value))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
