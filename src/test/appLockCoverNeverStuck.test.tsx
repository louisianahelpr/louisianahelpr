/**
 * Review of 2026-12-28: on a new phone restored from a backup, "nobody is signed in" was known before the phone's stored
 * settings had loaded. They then put the lock up over the log-in page: a blank cover, no button, until a force-quit.
 * The real AppLockGate and appLock; the stored settings load when the test says so.
 *
 * @mutate src/components/appLock/useNobodySignedIn.ts |   }, [supported, hydrated, isReady, |   }, [supported, isReady,
 * @mutate src/components/AppLockGate.tsx |       {showShield && <CoverWayOut />}\n |
 * @mutate src/components/appLock/CoverWayOut.tsx |       seconds = frozen ? 0 : seconds + 1; |       seconds = seconds + 1;
 * @mutate src/components/appLock/CoverWayOut.tsx |     nextLoadIsAFreshStart(true);\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  auth: { user: null, isReady: true } as { user: { id: string; email: string } | null; isReady: boolean; gaveUp?: boolean },
  loaded: null as unknown as () => void, signOut: null as unknown as () => Promise<unknown>, asked: 0,
}));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: true, isNativeIos: true }));
// The phone's stored settings, the lock among them, are copied back when the test says so.
vi.mock("@/lib/safeStorage", async (real) => ({
  ...(await real<object>()),
  ensureHydrated: () => new Promise<void>((r) => { h.loaded = () => { localStorage.setItem("helpr_app_lock_enabled", "1"); r(); }; }),
}));
vi.mock("@/lib/biometricGate", () => ({ getBiometryLabel: async () => "Face ID", isBiometricPromptOpen: () => false, requireBiometric: async () => { h.asked += 1; return false; } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => h.auth }));
vi.mock("@capacitor/app", () => ({ App: { addListener: async () => ({ remove: async () => undefined }) } }));
vi.mock("@/lib/authSignOut", () => ({ signOutWithPushCleanup: () => h.signOut() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { AppLockGate } from "@/components/AppLockGate";

const covered = () => document.querySelector("[data-app-lock]") !== null;
const wayOut = () => screen.queryByRole("button", { name: "Log in again" });
const show = () => render(<AppLockGate><p>my messages</p></AppLockGate>);
const seconds = (n: number) => act(async () => { await vi.advanceTimersByTimeAsync(n * 1000); });
const visibility = (v: "visible" | "hidden") => vi.spyOn(document, "visibilityState", "get").mockReturnValue(v);

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  Object.assign(h, { asked: 0, signOut: async () => ({ error: null }), auth: { user: null, isReady: true } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("a new phone restored from a backup", () => {
  it("nobody is signed in, and the stored settings load last: the log-in page stays usable", async () => {
    localStorage.clear();
    show();
    await seconds(0);
    expect(covered()).toBe(false);
    await act(async () => { h.loaded(); await vi.advanceTimersByTimeAsync(10); });
    expect(localStorage.getItem("helpr_app_lock_enabled"), "the premise: the lock's setting has now been read").toBe("1");
    expect(covered(), "a cover with no button over the log-in page").toBe(false);
    expect(h.asked).toBe(0);
  });
});

describe("the wordless cover stays up", () => {
  beforeEach(() => { localStorage.setItem("helpr_app_lock_enabled", "1"); h.auth = { user: null, isReady: false }; });

  it("after 10 seconds on screen it offers 'Log in again', and not before", async () => {
    show();
    await seconds(9);
    expect(covered()).toBe(true);
    expect(wayOut()).toBeNull();
    await seconds(2);
    expect(wayOut()).not.toBeNull();
    expect(wayOut()!.closest('[aria-hidden="true"]')).toBeNull();
  });

  it("time away from the app does not count", async () => {
    show();
    await seconds(6);
    const away = visibility("hidden");
    await seconds(60);
    away.mockReturnValue("visible");
    await seconds(6);
    expect(wayOut()).toBeNull();
  });

  it.each([["signs out", async () => ({ error: null })], ["fails to sign out", async () => { throw new Error("offline"); }]] as const)("pressed, it %s and starts over at the log-in page; nothing private is ever drawn", async (_what, signOut) => {
    h.signOut = vi.fn(signOut);
    const replace = vi.fn();
    vi.stubGlobal("location", { ...window.location, replace });
    show();
    await seconds(11);
    fireEvent.click(wayOut()!);
    vi.useRealTimers();
    await vi.waitFor(() => expect(replace.mock.calls).toEqual([["/login"]]));
    expect(h.signOut).toHaveBeenCalledTimes(1);
    expect(covered()).toBe(true);
    expect(screen.getByText("my messages").closest('[aria-hidden="true"]')).not.toBeNull();
    // The next start is a real opening: were anyone still signed in, it would ask for Face ID.
    expect(sessionStorage.getItem("helpr_app_lock_session")).toBe("0");
  });
});
