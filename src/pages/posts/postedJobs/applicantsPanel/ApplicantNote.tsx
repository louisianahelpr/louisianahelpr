import { useState } from "react";
import { Button } from "@/components/ui/button";
import { wordInLang as wl } from "@/lib/i18n/inLang";

/** A note longer than this gets "Read more" (JOB-151): two lines on the phone card hold about this much. */
const APPLICANT_NOTE_CLAMP_AT = 120;

/**
 * JOB-151 (deep audit 12-03): an applicant's note (up to 500 characters, often a question for the poster) was
 * clamped with no way to read the rest unless two applicants were picked for Compare. Same link Button and wording
 * as the job sheet's description (JobDetailTitleRow): "Read more" / "Show less", bark, 13 px bold.
 */
export function ApplicantNote({ message, clampClass, className, quoted = false }: {
  message: string;
  /** line-clamp-2 on the phone card, line-clamp-3 in the desktop table. */
  clampClass: string;
  className: string;
  quoted?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const long = message.length > APPLICANT_NOTE_CLAMP_AT;
  return (
    <>
      <p className={`${className} break-words ${long && !open ? clampClass : ""}`} style={{ color: "hsl(var(--ink-deep) / 0.72)" }}>
        {quoted ? `"${message}"` : message}
      </p>
      {long && (
        <Button type="button" variant="link" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="px-0 text-ds-13 font-sans font-bold" style={{ color: "hsl(var(--bark))" }}>
          {open ? wl("jp.note.less", "Show less") : wl("jp.note.more", "Read more")}
        </Button>
      )}
    </>
  );
}
