import type { ReactNode } from "react";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";

/**
 * V-281 (visual audit 12-3) gave the payout reminders in the bell a "Set up payouts" pill. That pill sends the member
 * to payout setup, so it shows only while setup is offered to them (owner ruling 2026-10-23: setup paused; owner
 * 2026-10-25: setup waits for the hire). usePayoutSetupPaused() is true while loading, on an error, while the
 * `payout_setup` switch is off and before anyone hired the member: no pill then, the row's words still say what to do.
 * NotificationPanelView mounts this only around the payout pill, so no other row asks the switch.
 * Class guard: src/test/payoutSetupPausedEntryPoints.test.ts (quickActions.ts / enNotifications.ts point here).
 */
export function PayoutSetupPillGate({ children }: { children: ReactNode }) {
  return usePayoutSetupPaused() ? null : <>{children}</>;
}
