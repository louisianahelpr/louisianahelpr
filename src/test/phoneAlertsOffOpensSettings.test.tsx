/**
 * IPH-12 (audit 2026-12-27): a member who once said no to phone alerts kept being offered "Turn on phone alerts" in the
 * Inbox. The tap opened our sheet, iOS stayed silent (it asks once), a message told them to find the setting, and the
 * card was still there. Now the card says alerts are off and its button opens the iPhone's Settings, and it goes once
 * they come back with alerts on. The same button is on Settings > Notifications and on a refused location or camera.
 *
 * @mutate src/components/NotificationPanel.tsx |         setPushBlocked(p === "denied"); |
 * @mutate src/components/NotificationPanel.tsx |         if (p === "granted") setPushEnabled(true); |
 * @mutate src/components/NotificationPanelView.tsx | size="sm" onClick={pushBlocked ? openIphoneSettings : enablePush} | size="sm" onClick={enablePush}
 * @mutate src/lib/nativeCamera.ts |       options: settingsToastAction(), // IPH-12 |       options: undefined, // IPH-12
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, waitForElementToBeRemoved } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { __resetNotificationFeedLoad } from "@/components/notificationPanel/notificationFeed";
import { __resetNotificationStore } from "@/components/notificationPanel/notificationStore";

const phone = vi.hoisted(() => ({ answer: "denied", ios: true }));
vi.mock("@/lib/nativeInit", async (real) => ({
  ...(await real<typeof import("@/lib/nativeInit")>()),
  isNativePlatform: true,
  get isNativeIos() { return phone.ios; },
}));
vi.mock("@/lib/pushPermissionNudge", async (real) => ({ ...(await real<typeof import("@/lib/pushPermissionNudge")>()), readPushPermission: async () => phone.answer }));
vi.mock("@/lib/pushNotifications", () => ({ isPushSupported: () => true, registerServiceWorker: () => {}, showLocalNotification: () => {}, getPushPermission: () => "default" }));
const ask = vi.hoisted(() => vi.fn(async () => "refused"));
vi.mock("@/lib/nativePush", () => ({ useRequestPushPermissionOutcome: () => ask }));
const chain = (): unknown => new Proxy(function () {}, {
  get: (_t, p) => (p === "then" ? (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(r) : () => chain()),
  apply: () => chain(),
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) }, from: () => chain(), channel: () => chain(), removeChannel: () => {} } }));
vi.mock("@/lib/realtimeRecovery", () => ({ subscribeWithRecovery: () => ({ close: () => {}, unsubscribe: () => {}, dispose: () => {} }) }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
const openSettings = vi.hoisted(() => vi.fn());
vi.mock("@/lib/iphoneSettings", async (real) => ({ ...(await real<typeof import("@/lib/iphoneSettings")>()), openIphoneSettings: openSettings }));

import NotificationPanelModule from "@/components/NotificationPanel";
import { settingsToastAction } from "@/lib/iphoneSettings";
import { pickerFailure } from "@/lib/nativeCamera";

const Panel = NotificationPanelModule as unknown as React.ComponentType<{ inline?: boolean }>;
const inbox = async () => { await act(async () => { render(<MemoryRouter><Panel inline /></MemoryRouter>); }); };
const card = () => document.querySelector("[data-notif-push-card]");

beforeEach(() => { __resetNotificationFeedLoad(); __resetNotificationStore(); phone.answer = "denied"; phone.ios = true; ask.mockClear(); openSettings.mockClear(); });
afterEach(cleanup);

describe("the Inbox card once iOS has a no", () => {
  it("says alerts are off, opens Settings, never our sheet, and goes away when they come back with alerts on", async () => {
    await inbox();
    await waitFor(() => expect(card()?.textContent).toContain("Phone alerts are off for Louisiana Helpr. Turn on Notifications in Settings."));
    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
    phone.answer = "granted";
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitForElementToBeRemoved(card).catch(() => { /* already gone */ });
    expect(card()).toBeNull();
  });

  it("not asked yet: the card asks, as before", async () => {
    phone.answer = "prompt";
    await inbox();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on phone alerts" }));
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe("a refused camera, photos or location", () => {
  it("carries the button in the iPhone app only", () => {
    const refused = () => pickerFailure(new Error("User denied access to camera"), "camera")?.options;
    expect(refused()?.action.label).toBe("Open Settings");
    phone.ios = false;
    expect(refused()).toBeUndefined();
    expect(settingsToastAction()).toBeUndefined();
  });
});
