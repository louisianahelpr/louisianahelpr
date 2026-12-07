import "@/lib/i18n/enTracker";
import { t } from "@/lib/i18n/language";

/**
 * FTU-0513 (first-time user audit 12-03, High): after "I've arrived" without a GPS match, the amber line says the
 * poster has to tap "Confirm they've arrived", and nothing else. For a porch or lawn job the poster is often away, so the
 * Helpr did not know whether to wait, leave or start. This muted line under it says the poster has been told and names
 * the way out: Message them, or More, then Report a problem ("wasn't there or wouldn't respond", poster_no_show in
 * disputeReasons.ts). Shown by JobTrackingView on the tracker door only (never the wrap-up door), for the Helpr.
 */
export function ArrivalWayOutNote({ posterName }: { posterName?: string | null }) {
  const name = posterName?.trim().split(/\s+/)[0] || t("trk.share.posterFallback");
  return (
    <p data-arrival-way-out="" className="text-ds-11 text-center text-muted-foreground">
      {t("trk.arrivalWayOut", { name })}
    </p>
  );
}
