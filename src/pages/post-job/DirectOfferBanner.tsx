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
import { formatName } from "@/lib/utils";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

/** "24 hours" / "24 horas": the window in the poster's language (the Hire sheet's own words, jp.hire.hour1 / hoursN). */
function windowWords(hours: number): string {
  return hours === 1 ? wordInLang("jp.hire.hour1", offerWindowLabel(1)) : wordInLang("jp.hire.hoursN", offerWindowLabel(hours), { n: hours });
}

interface DirectOfferBannerProps {
  offerToHelperName: string;
  onCancel: () => void;
  /** Hours the offer is held for this helpr before the job opens to everyone. */
  responseHours: number;
  onResponseHoursChange: (hours: number) => void;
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
}: DirectOfferBannerProps) {
  // "First L." (owner 2026-10-21: never a member's last name); formatName is
  // a no-op on a name already in that form.
  // The raw full name (useJobFormEffects stores it unformatted): formatted here once. A profile with no name reads
  // "this Helpr" (audit 11-21, P2: it read "this H." when the name was formatted twice, and "your saved Helpr" was
  // wrong for an offer from a public profile the poster never saved).
  const name = formatName(offerToHelperName, "this Helpr");
  // JOB-178 (fix queue 1203 Q4-58): the whole banner in the poster's language, not a Spanish title over English lines.
  useLanguage();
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
            {wordInLang("pub.offerBanner.body", `They'll have ${windowWords(responseHours)} to accept before this job opens to all Helprs.`, { window: windowWords(responseHours) })}
          </p>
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
          {wordInLang("pub.offerBanner.firstLook", "First look for")}
        </Label>
        <Select
          value={String(responseHours)}
          onValueChange={(v) => onResponseHoursChange(parseInt(v, 10))}
        >
          <SelectTrigger id="direct-offer-window" className="h-11 flex-1 min-w-0 rounded-[14px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OFFER_RESPONSE_WINDOWS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {windowWords(Number(o.value))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
