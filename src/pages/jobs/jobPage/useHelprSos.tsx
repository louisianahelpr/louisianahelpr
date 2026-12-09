import { useState, type ReactNode } from "react";
import { SosShareSheet, sosOffered, sosOfferedForSlot } from "@/components/SosShareButton";
import "@/lib/i18n/enJobWorking";
import { useLanguage } from "@/lib/i18n/language";
import type { RowAction } from "./JobPageActionRow";

/**
 * Audit 12-1 #71 (gap-walk-2): the poster's job page had "SOS — call 911 or share where you are" in More options, but
 * the hired Helpr's page for the same arrived job offered only Message and Open in Jobs; the Helpr's SOS lived only
 * inside the Working card. The same entry and the same "Are you safe?" sheet (SosShareSheet), in the Helpr's More
 * options (never a peer of Message, Q2592), while SOS is offered (on site, not done). Guard: src/pages/jobs/jobPage/JobPage.test.tsx ("SOS in More options").
 *
 * JOB-257 (audit 12-03): a crew job's own stamps belong to nobody, so for a crew member `crewSlot` is their own roster
 * row (null while it loads or once they are off the crew) and the rule reads it. Undefined: not a crew member.
 */
export function useHelprSos(
  job: { id: string; helper_on_the_way_at?: string | null; helper_arrived_at?: string | null; helper_completed_at?: string | null; poster_completed_at?: string | null } | null | undefined,
  isHired: boolean,
  crewSlot?: Parameters<typeof sosOfferedForSlot>[0],
): { action: RowAction | null; sheet: ReactNode } {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const offered = !!job && (crewSlot !== undefined ? sosOfferedForSlot(crewSlot, job) : sosOffered(job));
  if (!job || !isHired || !offered) return { action: null, sheet: null };
  return {
    action: { key: "sos", label: t("jw.page.sos"), go: () => setOpen(true), inMenu: true },
    sheet: <SosShareSheet jobId={job.id} open={open} onOpenChange={setOpen} />,
  };
}
