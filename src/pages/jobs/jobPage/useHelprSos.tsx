import { useState, type ReactNode } from "react";
import { SosShareSheet, sosOffered } from "@/components/SosShareButton";
import "@/lib/i18n/enJobWorking";
import { useLanguage } from "@/lib/i18n/language";
import type { RowAction } from "./JobPageActionRow";

/**
 * Audit 12-1 #71 (gap-walk-2): the poster's job page had "SOS — call 911 or share where you are" in More options, but
 * the hired Helpr's page for the same arrived job offered only Message and Open in Jobs; the Helpr's SOS lived only
 * inside the Working card. The same entry and the same "Are you safe?" sheet (SosShareSheet), in the Helpr's More
 * options (never a peer of Message, Q2592), while SOS is offered (on site, not done). Guard: src/pages/jobs/jobPage/JobPage.test.tsx ("SOS in More options").
 */
export function useHelprSos(
  job: { id: string; helper_on_the_way_at?: string | null; helper_arrived_at?: string | null; helper_completed_at?: string | null; poster_completed_at?: string | null } | null | undefined,
  isHired: boolean,
): { action: RowAction | null; sheet: ReactNode } {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  if (!job || !isHired || !sosOffered(job)) return { action: null, sheet: null };
  return {
    action: { key: "sos", label: t("jw.page.sos"), go: () => setOpen(true), inMenu: true },
    sheet: <SosShareSheet jobId={job.id} open={open} onOpenChange={setOpen} />,
  };
}
