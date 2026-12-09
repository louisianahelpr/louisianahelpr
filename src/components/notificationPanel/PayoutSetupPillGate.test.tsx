/**
 * The bell's "Set up payouts" pill (V-281) shows only while payout setup is offered to the member
 * (payoutSetupPausedEntryPoints.test.ts classifies quickActions.ts / enNotifications.ts by this gate).
 *
 * @mutate src/components/notificationPanel/PayoutSetupPillGate.tsx |   return usePayoutSetupPaused() ? null : <>{children}</>; |   return <>{children}</>;
 * @mutate src/components/NotificationPanelView.tsx | return action?.label === SET_UP_PAYOUTS_LABEL ? <PayoutSetupPillGate>{pills}</PayoutSetupPillGate> : pills; | return pills;
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const paused = vi.hoisted(() => ({ value: true }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => paused.value }));

import { PayoutSetupPillGate } from "./PayoutSetupPillGate";

describe("PayoutSetupPillGate", () => {
  it("draws no payout pill while setup is not offered", () => {
    paused.value = true;
    render(<PayoutSetupPillGate><button type="button">Set up payouts</button></PayoutSetupPillGate>);
    expect(screen.queryByRole("button", { name: "Set up payouts" })).toBeNull();
  });

  it("draws the pill once setup is offered", () => {
    paused.value = false;
    render(<PayoutSetupPillGate><button type="button">Set up payouts</button></PayoutSetupPillGate>);
    expect(screen.getByRole("button", { name: "Set up payouts" })).toBeTruthy();
  });

  it("the bell wraps only its payout pill in the gate", () => {
    const view = readFileSync(join(__dirname, "..", "NotificationPanelView.tsx"), "utf8");
    expect(view).toContain("return action?.label === SET_UP_PAYOUTS_LABEL ? <PayoutSetupPillGate>{pills}</PayoutSetupPillGate> : pills;");
  });
});
