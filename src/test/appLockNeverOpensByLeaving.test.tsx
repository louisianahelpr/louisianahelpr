/**
 * Review of 2026-12-28, live in the app: with the Face ID lock up, cancel Face ID, press Home and come back inside the
 * grace minute, and the account opened with no Face ID. Leaving recorded a new "left at" time while locked, and coming
 * back read it as a short trip. The REAL appLock, storage and AppLockGate; only the phone's events, its clock and the
 * Face ID sheet are stand-ins.
 *
 * @mutate src/components/AppLockGate.tsx |           if (isAppLockEnabled() && !lockedNow()) recordBackgroundedAt(); |           if (isAppLockEnabled()) recordBackgroundedAt();
 * @mutate src/components/AppLockGate.tsx |           if (lockedNow() \|\| shouldLockOnResume(readBackgroundedAt())) { |           if (shouldLockOnResume(readBackgroundedAt()) \|\| setLocked(false)) {
 * @mutate src/components/appLock/useLockState.ts |     now.current = on;\n    if (on) clearBackgroundedAt(); |     now.current = on;
 * @mutate src/components/appLock/useLockState.ts |     if (on) clearBackgroundedAt();\n    return on; |     return on;
 * @mutate src/lib/appLock.ts | if (typeof window !== "undefined" && !isContinuedAppSession && isAppLockSupported()) clearBackgroundedAt(); |
 * @mutate src/lib/ota/otaUpdater.ts |     nextLoadIsAFreshStart(true); |
 * @mutate src/lib/ota/otaUpdater.ts |     nextLoadIsAFreshStart(false); |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

const phone = vi.hoisted(() => ({ on: {} as Record<string, (i: { isActive: boolean }) => void>, faceId: false, asked: 0, set: null as unknown as () => Promise<void> }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: true, isNativeIos: true }));
vi.mock("@capacitor/preferences", () => {
  const kept = new Map<string, string>();
  return { Preferences: {
    keys: async () => ({ keys: [...kept.keys()] }), get: async ({ key }: { key: string }) => ({ value: kept.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => { kept.set(key, value); }, remove: async ({ key }: { key: string }) => { kept.delete(key); },
  } };
});
vi.mock("@/lib/biometricGate", () => ({ getBiometryLabel: async () => "Face ID", isBiometricPromptOpen: () => false, requireBiometric: async () => { phone.asked += 1; return phone.faceId; } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1", email: "owner@example.com" }, isReady: true }) }));
vi.mock("@capacitor/app", () => ({ App: {
  addListener: async (e: string, h: (i: { isActive: boolean }) => void) => { phone.on[e] = h; return { remove: async () => undefined }; },
  getInfo: async () => ({ build: "9301" }),
} }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/ota/otaManifest", async (real) => ({ ...(await real<object>()), verifyOtaManifest: async () => true, parseOtaManifest: () => ({ version: "ota-2", minNativeBuild: 1, files: [] }), decideOtaUpdate: () => ({ install: true }) }));
vi.mock("@capgo/capacitor-updater", () => ({ CapacitorUpdater: { list: async () => ({ bundles: [{ id: "b-1", version: "ota-2", status: "pending" }] }), set: () => phone.set() } }));

import { AppLockGate } from "@/components/AppLockGate";
import { APP_LOCK_BACKGROUNDED_AT_KEY, setAppLockEnabled } from "@/lib/appLock";

const leftAt = () => localStorage.getItem(APP_LOCK_BACKGROUNDED_AT_KEY);
const lockUp = () => document.querySelector('[data-app-lock="locked"]') !== null;
const tick = () => act(async () => { await Promise.resolve(); });
const leave = async () => { act(() => { phone.on.appStateChange({ isActive: false }); phone.on.pause({ isActive: false }); }); await tick(); };
const comeBackAfter = async (seconds: number) => {
  vi.setSystemTime(Date.now() + seconds * 1000);
  act(() => { phone.on.resume({ isActive: true }); phone.on.appStateChange({ isActive: true }); });
  await tick();
};
/** The app is opened and its lock is up; Face ID was asked for and cancelled. */
async function openedLocked() {
  render(<AppLockGate><p>my messages</p></AppLockGate>);
  await waitFor(() => expect(phone.asked).toBe(1));
  await waitFor(() => expect(phone.on.appStateChange && phone.on.pause && phone.on.resume).toBeTruthy());
  await waitFor(() => expect((screen.getByRole("button", { name: /unlock/i }) as HTMLButtonElement).disabled).toBe(false));
  expect(lockUp()).toBe(true);
}
const unlock = async () => {
  phone.faceId = true;
  act(() => screen.getByRole("button", { name: /unlock/i }).click());
  await waitFor(() => expect(lockUp()).toBe(false));
  phone.faceId = false;
};
/** The page starts again (a killed app: `killed`; a reload: the same run). What the new start decides. */
async function nextStart({ killed = false } = {}) {
  cleanup();
  if (killed) sessionStorage.clear();
  vi.resetModules();
  const lock = await import("@/lib/appLock");
  return { locks: lock.shouldLockOnFreshStart(), sameRun: lock.isContinuedAppSession };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  localStorage.clear();
  sessionStorage.setItem("helpr_app_lock_session", "1"); // the app loaded above is running
  Object.assign(phone, { on: {}, faceId: false, asked: 0, set: async () => {} });
  setAppLockEnabled(true);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the lock is up, Face ID was cancelled", () => {
  it.each([5, 59, 61, 3600])("they leave and come back after %i seconds: still locked, and Face ID is asked for again", async (seconds) => {
    await openedLocked();
    await leave();
    expect(leftAt(), "leaving a locked app recorded a time").toBeNull();
    await comeBackAfter(seconds);
    expect(lockUp(), "the account opened with no Face ID").toBe(true);
    expect(phone.asked).toBe(2);
    // And again: the second trip is no better than the first.
    await leave();
    await comeBackAfter(5);
    expect(lockUp()).toBe(true);
    await unlock();
  });

  it("a time left over from before is spent when the lock goes up", async () => {
    localStorage.setItem(APP_LOCK_BACKGROUNDED_AT_KEY, String(Date.now() - 1_000));
    await openedLocked();
    expect(leftAt()).toBeNull();
  });

  it("the app is killed while locked, or its page is reloaded: locked", async () => {
    await openedLocked();
    await leave();
    expect(await nextStart({ killed: true })).toEqual({ locks: true, sameRun: false });
    expect(await nextStart()).toEqual({ locks: true, sameRun: true });
  });
});

describe("the app is open", () => {
  it("left and back inside the minute: open, no Face ID; after it: locked, and leaving again does not open it", async () => {
    await openedLocked();
    await unlock();
    const asked = phone.asked;
    await leave();
    expect(leftAt()).not.toBeNull();
    await comeBackAfter(59);
    expect(lockUp()).toBe(false);
    expect(phone.asked).toBe(asked);
    expect(leftAt(), "a trip that was used up can be used again").toBeNull();

    await leave();
    await comeBackAfter(61);
    expect(lockUp()).toBe(true);
    expect(leftAt(), "the lock went up with a time still stored").toBeNull();
    await leave();
    await comeBackAfter(5);
    expect(lockUp()).toBe(true);
  });

  it("a page reload inside the minute is the same visit: open", async () => {
    await openedLocked();
    await unlock();
    await leave();
    expect(await nextStart()).toEqual({ locks: false, sameRun: true });
  });
});

describe("updates", () => {
  /** Open and used a moment ago: the case where a stored time could let the next start in. */
  const usedAMomentAgo = async () => { await openedLocked(); await unlock(); await leave(); expect(leftAt()).not.toBeNull(); };
  const forced = async () => {
    vi.stubGlobal("__OTA_BUNDLE__", "1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.resetModules();
    return (await import("@/lib/ota/otaUpdater")).applyPublishedUpdateNow();
  };

  it("'Update to continue' restarts into the new version: locked", async () => {
    await usedAMomentAgo();
    expect(await forced()).toBe("restarting");
    expect(await nextStart()).toEqual({ locks: true, sameRun: false });
  });

  it("that restart was refused: the same visit goes on, and nothing stored opens the lock", async () => {
    await usedAMomentAgo();
    phone.set = async () => { throw new Error("no such bundle"); };
    expect(await forced()).toBe("failed");
    expect(await nextStart()).toEqual({ locks: true, sameRun: true });
  });

  it("a new version that never reached the lock is rolled back to the old one: locked", async () => {
    await usedAMomentAgo();
    // Killed, opened again: the new version starts, never gets as far as AppLockGate, and the plugin reloads the old one.
    await nextStart({ killed: true });
    expect(await nextStart()).toEqual({ locks: true, sameRun: true });
  });
});
