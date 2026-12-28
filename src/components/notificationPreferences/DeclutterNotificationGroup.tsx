import type { ReactNode } from "react";
import { useShowFollowScroll } from "./useShowFollowScroll";
import { useFeature } from "@/hooks/useFeature";
import { declutterRows } from "./constants";
import type { Row } from "./types";
import { NotificationGroupSection } from "./NotificationGroupSection";
import "@/lib/i18n/enNotifPrefs";
import { t } from "@/lib/i18n/language";

/**
 * The "Declutter" group on the Notifications screen (owner 2026-10-28, via the
 * lead: "Yes, build them"): one switch per declutter_* notification kind
 * (migration 20261028162048). Shown only to a member who has Declutter, and
 * every row, Wanted matches included: it also governs saved Declutter searches (Q2464), so it shows even while
 * Wanted is off for them. Its own component
 * so the switch reads happen only where the group can show.
 */
export function DeclutterNotificationGroup({ renderRow, status, dailyMax = null }: { renderRow: (row: Row) => ReactNode; status: string;
  /** #16: the "most a day" choices, once their columns are deployed. */
  dailyMax?: ReactNode;
}) {
  const declutterOn = useFeature("declutter");
  // Declutter settings' Notifications row links here with ?show=declutter: open at this group, not the top of the screen,
  // and follow it while the rows above it load (Q2566; the logic lives in useShowFollowScroll since FTU-0487).
  const { ref: heading } = useShowFollowScroll<HTMLDivElement>("declutter", declutterOn);
  if (!declutterOn) return null;
  return (
    <NotificationGroupSection group="declutter" label={t("np.dc.title")} status={status} description={t("np.dc.body")} headerRef={heading} testId="declutter-notification-group">
      {declutterRows.map((r) => renderRow(r))}
      {dailyMax}
    </NotificationGroupSection>
  );
}
