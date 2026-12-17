import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/ui/FieldError";
import { contactLeakFieldError } from "@/lib/contactLeakField";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enPostJob";

/** The post-job Access & Parking notes (LogisticsSection's extras). */
export function AccessNotesField({ specialRequirements, setSpecialRequirements }: { specialRequirements: string; setSpecialRequirements: (v: string) => void }) {
  const { t: tr } = useLanguage();
  const accessLeak = contactLeakFieldError(specialRequirements, "access and parking notes"); // JOB-072
  return (
      <div className="space-y-2.5">
        <Label htmlFor="requirements">{tr("postJob.w.access")}</Label>
        <Textarea id="requirements" value={specialRequirements} onChange={(e) => setSpecialRequirements(e.target.value)} placeholder={tr("postJob.w.accessPh")} rows={2} maxLength={500} autoCapitalize="sentences" aria-invalid={!!accessLeak || undefined} aria-describedby={accessLeak ? "requirements-contact-leak" : undefined} />
        {/* JOB-072: the same scan the server runs on these notes, inline, before Pay. */}
        {accessLeak && <FieldError id="requirements-contact-leak">{accessLeak}</FieldError>}
      </div>
  );
}
