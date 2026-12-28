/**
 * Review of 2026-12-28: with no signal, or a slow one, the app stops waiting for the saved sign-in and shows itself
 * signed out. The Face ID lock came down for that, and stayed down when the sign-in arrived: the account opened with no
 * Face ID. The real AppLockGate and appLock; what useAuthReady says at each moment is given here (that it tells "gave up
 * waiting" from "signed out" is src/hooks/useAuthReady.test.tsx).
 *
 * @mutate src/components/appLock/useNobodySignedIn.ts |     owed.current = gaveUp && (owed.current \|\| lockedNow()); |     owed.current = false;
 * @mutate src/components/appLock/useNobodySignedIn.ts |     owed.current = gaveUp && (owed.current \|\| lockedNow()); |     owed.current = lockedNow();
 * @mutate src/components/appLock/useNobodySignedIn.ts |       hasAutoPrompted.current = false; |
 * @mutate src/components/AppLockGate.tsx | gaveUp: Boolean(gaveUp) } | gaveUp: false }
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

type Auth = { user: { id: string; email: string } | null; isReady: boolean; gaveUp?: boolean };
const OWNER = { id: "u1", email: "owner@example.com" };
const h = vi.hoisted(() => ({ auth: null as unknown as Auth, tell: new Set<() => void>(), faceId: false, asked: 0 }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: true, isNativeIos: true }));
vi.mock("@/lib/biometricGate", () => ({ getBiometryLabel: async () => "Face ID", isBiometricPromptOpen: () => false, requireBiometric: async () => { h.asked += 1; return h.faceId; } }));
vi.mock("@/hooks/useAuthReady", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useAuthReady: () => useSyncExternalStore((cb) => { h.tell.add(cb); return () => h.tell.delete(cb); }, () => h.auth) };
});
const phone = vi.hoisted(() => ({ on: {} as Record<string, (i: { isActive: boolean }) => void> }));
vi.mock("@capacitor/app", () => ({ App: { addListener: async (e: string, fn: (i: { isActive: boolean }) => void) => { phone.on[e] = fn; return { remove: async () => undefined }; } } }));

/** What a start decides: locked, unless a test says the page was reloaded inside the grace minute. */
const decide = vi.hoisted(() => ({ lock: true }));
vi.mock("@/lib/appLock", async (real) => {
  const lock = await real<typeof import("@/lib/appLock")>();
  return { ...lock, shouldLockOnFreshStart: () => decide.lock && lock.shouldLockOnFreshStart() };
});

import { AppLockGate } from "@/components/AppLockGate";
import { setAppLockEnabled } from "@/lib/appLock";

const says = async (auth: Auth) => { await act(async () => { h.auth = auth; for (const cb of [...h.tell]) cb(); }); };
const lockUp = () => document.querySelector('[data-app-lock="locked"]') !== null;
const covered = () => document.querySelector("[data-app-lock]") !== null;

beforeEach(async () => {
  localStorage.clear();
  decide.lock = true;
  Object.assign(h, { faceId: false, asked: 0, auth: { user: null, isReady: false } });
  setAppLockEnabled(true);
  render(<AppLockGate><p>the app</p></AppLockGate>);
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  expect(covered()).toBe(true);
});
afterEach(() => { cleanup(); h.tell.clear(); });

describe("the app is opened with the lock on", () => {
  it("gave up waiting, then the sign-in arrives: locked, and Face ID is asked for", async () => {
    await says({ user: null, isReady: true, gaveUp: true });
    expect(covered(), "the log-in page must stay reachable").toBe(false);
    await says({ user: OWNER, isReady: true });
    expect(lockUp(), "the account opened with no Face ID").toBe(true);
    await waitFor(() => expect(h.asked).toBe(1));
    await waitFor(() => expect((screen.getByRole("button", { name: /unlock/i }) as HTMLButtonElement).disabled).toBe(false));
    h.faceId = true;
    act(() => screen.getByRole("button", { name: /unlock/i }).click());
    await waitFor(() => expect(lockUp()).toBe(false));
    // Asked once: a later refresh of the same sign-in changes nothing.
    await says({ user: { ...OWNER }, isReady: true });
    expect(lockUp()).toBe(false);
  });

  it("really signed out, then they log in: no Face ID on top of the password they just typed", async () => {
    await says({ user: null, isReady: true, gaveUp: false });
    await says({ user: OWNER, isReady: true });
    expect(lockUp()).toBe(false);
    expect(h.asked).toBe(0);
  });

  // The lock was not up (a page reload inside the grace minute), so nothing was owed yet, and nobody's time is recorded.
  // @mutate src/components/AppLockGate.tsx |           if (!userRef.current) return leftWithNobody(); |           if (!userRef.current) return;
  // @mutate src/components/appLock/useNobodySignedIn.ts |     if (guessing.current && isAppLockEnabled()) owed.current = true; |     if (guessing.current) owed.current = true;
  it.each([["the lock is on: locked", true], ["the lock is off: open", false]])("gave up waiting, they leave, the sign-in arrives; %s", async (_what, on) => {
    cleanup();
    setAppLockEnabled(on);
    phone.on = {};
    h.auth = { user: null, isReady: true, gaveUp: true };
    decide.lock = false;
    render(<AppLockGate><p>the app</p></AppLockGate>);
    await waitFor(() => expect(phone.on.pause && phone.on.resume).toBeTruthy());
    expect(covered()).toBe(false);
    act(() => phone.on.pause({ isActive: false }));
    act(() => phone.on.resume({ isActive: true }));
    await says({ user: OWNER, isReady: true });
    expect(lockUp()).toBe(on);
  });

  it("gave up, then learned nobody is signed in: the same, no Face ID after the log-in", async () => {
    await says({ user: null, isReady: true, gaveUp: true });
    await says({ user: null, isReady: true, gaveUp: false });
    await says({ user: OWNER, isReady: true });
    expect(lockUp()).toBe(false);
  });
});
