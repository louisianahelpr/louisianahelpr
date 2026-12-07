import type { ReactNode } from "react";
import { useShowFollowScroll } from "./useShowFollowScroll";
import { useFeature } from "@/hooks/useFeature";
import { declutterRows } from "./constants";
import type { Row } from "./types";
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
export function DeclutterNotificationGroup({ renderRow }: { renderRow: (row: Row) => ReactNode }) {
  const declutterOn = useFeature("declutter");
  // Declutter settings' Notifications row links here with ?show=declutter: open at this group, not the top of the screen,
  // and follow it while the rows above it load (Q2566; the logic lives in useShowFollowScroll since FTU-0487).
  const { ref: heading } = useShowFollowScroll<HTMLDivElement>("declutter", declutterOn);
  if (!declutterOn) return null;
  return (
    <>
      <div
        ref={heading}
        className="px-3 min-[360px]:px-4 pt-3 pb-1.5 shrink-0"
        style={{ borderBottom: "0.5px solid hsl(var(--olivewood) / 0.08)" }}
        data-testid="declutter-notification-group"
      >
        <h2 className="font-sans font-semibold text-ds-13 mb-0" style={{ color: "hsl(var(--ink-deep))" }}>
          {t("np.dc.title")}
        </h2>
        <p className="font-sans mt-0.5 text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {t("np.dc.body")}
        </p>
      </div>
      {declutterRows.map((r) => renderRow(r))}
    </>
  );
}
