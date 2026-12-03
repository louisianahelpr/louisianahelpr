/**
 * Fix queue 12-03, packet Q4-29: FTU-1575. iPhone Safari outside the Home Screen gets "Get the app for
 * notifications", whose button opens the App Store listing, never the old "Add to Home Screen" steps.
 *
 * @mutate src/hooks/useWebPush.ts | () => { window.location.assign(APP_STORE_URL); } | () => {}
 * @mutate src/hooks/usePermissionRationale.ts |     cta: "Get the app", |     cta: "Got it",
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const env = { apis: false, iosTab: true };

vi.mock("@/lib/webPushSupport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/webPushSupport")>()),
  hasWebPushApis: () => env.apis,
  isIosOutsideHomeScreen: () => env.iosTab,
}));
vi.mock("@/lib/pushPermissionNudge", () => ({ waitForNoModal: async () => true }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));

import { offerWebPushAfterJobAction } from "@/hooks/useWebPush";
import { __resolveRationale, usePermissionRationaleState } from "@/hooks/usePermissionRationale";
import { APP_STORE_URL } from "@/lib/appStore";

const sheet = () => renderHook(() => usePermissionRationaleState()).result.current;

describe("FTU-1575: iPhone web visitors are pointed at the App Store app for notifications", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("FTU-1575: the sheet's 'Get the app' opens the App Store listing", async () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, assign } });
    try {
      const p = offerWebPushAfterJobAction();
      // The sheet opens (lazy explainer), then the visitor taps its primary button.
      await vi.waitFor(() => expect(sheet().state.kind).toBe("notifications_home_screen"));
      const { copy } = sheet();
      expect(copy?.title).toBe("Get the app for notifications");
      expect(copy?.cta).toBe("Get the app");
      expect(copy?.body).not.toMatch(/Home Screen/);
      expect(assign).not.toHaveBeenCalled();
      __resolveRationale(true);
      await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(APP_STORE_URL));
      await p;
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });
});
