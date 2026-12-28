/**
 * IPH-08 (audit 2026-12-27): with the Face ID lock up, a phone alert that came in drew its toast on top of the lock:
 * the sender, the message and a View button. The real push listener and the real AppLockGate, joined here:
 *   - locked: no toast is made, and <html data-app-covered> hides the toaster (index.css) for any other toast;
 *   - unlocked: the alert shows then, View included; the newest three when many waited;
 *   - signed out behind the lock: what waited is dropped, never shown to whoever signs in next.
 *
 * @mutate src/lib/nativePush.ts |           whenAppUncovered(() => { |           ((show: () => void) => show())(() => {
 * @mutate src/components/AppLockGate.tsx |   useAppCovered(supported && (locked \|\| covered), Boolean(user)); |   useAppCovered(false, Boolean(user));
 * @mutate src/lib/appLockCover.ts |   const ready = signedIn ? waiting : []; |   const ready = waiting;
 * @mutate src/index.css | html[data-app-covered] [data-sonner-toaster] {\n  visibility: hidden !important; | html[data-app-covered] [data-sonner-toaster] {\n  visibility: visible;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { blankCssComments } from "./helpers/blankNonCode";

const phone = vi.hoisted(() => ({
  user: { id: "u1", email: "owner@example.com" } as { id: string; email: string } | null,
  push: {} as Record<string, (n: unknown) => Promise<void>>,
  faceIdPasses: false,
}));
vi.mock("@/lib/nativeInit", async (real) => ({ ...(await real<typeof import("@/lib/nativeInit")>()), isNativePlatform: true, isNativeIos: true }));
vi.mock("@/lib/biometricGate", () => ({ getBiometryLabel: async () => "Face ID", isBiometricPromptOpen: () => false, requireBiometric: async () => phone.faceIdPasses }));
vi.mock("@/lib/appLock", () => ({
  APP_LOCK_DEMO: false, APP_LOCK_DEMO_EMAIL: "", clearBackgroundedAt: vi.fn(), isAppLockEnabled: () => true, isAppLockSupported: () => true,
  readBackgroundedAt: () => null, recordBackgroundedAt: vi.fn(), shouldLockOnFreshStart: () => true, shouldLockOnResume: () => true,
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: phone.user, isReady: true }) }));
vi.mock("@capacitor/app", () => ({ App: { addListener: async () => ({ remove: async () => undefined }), getLaunchUrl: async () => ({}) } }));
vi.mock("@capacitor/browser", () => ({ Browser: { close: vi.fn() } }));
vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    addListener: async (name: string, fn: (n: unknown) => Promise<void>) => { phone.push[name] = fn; return { remove: vi.fn() }; },
    checkPermissions: async () => ({ receive: "prompt" }),
    register: async () => undefined,
  },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }) } },
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { AppLockGate } from "@/components/AppLockGate";
import { useNativePushSetup } from "@/lib/nativePush";

const App = () => <AppLockGate><p>the app</p></AppLockGate>;
const alert = (n: number) => phone.push.pushNotificationReceived({ title: `Message from Ann S. ${n}`, body: "The key is under the blue pot", data: { link: "/messages" } });
const covered = () => document.documentElement.hasAttribute("data-app-covered");

beforeEach(async () => {
  toast.mockClear();
  phone.user = { id: "u1", email: "owner@example.com" };
  phone.faceIdPasses = false;
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;
  renderHook(() => useNativePushSetup(), { wrapper });
  await waitFor(() => expect(phone.push.pushNotificationReceived).toBeDefined());
});
afterEach(cleanup);

describe("a phone alert while the app is locked", () => {
  it("shows nothing over the lock, then shows once Face ID opens the app", async () => {
    render(<App />);
    const unlock = await screen.findByRole("button", { name: /unlock/i });
    await waitFor(() => expect(unlock).toBeEnabled());
    expect(covered()).toBe(true);
    for (const n of [1, 2, 3, 4]) await act(() => alert(n));
    expect(toast, "the message was drawn over the lock").not.toHaveBeenCalled();
    phone.faceIdPasses = true;
    await act(async () => { unlock.click(); });
    await waitFor(() => expect(covered()).toBe(false));
    expect(toast.mock.calls.map((c) => c[0])).toEqual(["Message from Ann S. 2", "Message from Ann S. 3", "Message from Ann S. 4"]);
    expect((toast.mock.calls[2][1] as { action?: { label: string } }).action?.label).toBe("View");
    // Open now: the next one shows at once.
    await act(() => alert(5));
    expect(toast).toHaveBeenCalledTimes(4);
  });

  it("signed out behind the lock: the waiting alert is dropped", async () => {
    const { rerender } = render(<App />);
    await screen.findByRole("button", { name: /unlock/i });
    await act(() => alert(1));
    phone.user = null;
    rerender(<App />);
    await waitFor(() => expect(covered()).toBe(false));
    expect(toast).not.toHaveBeenCalled();
  });

  it("the toaster is hidden under the cover, whatever made the toast", () => {
    const css = blankCssComments(readFileSync("src/index.css", "utf8"));
    expect(css).toMatch(/html\[data-app-covered\] \[data-sonner-toaster\] \{\s*visibility: hidden !important;/);
  });
});
