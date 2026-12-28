/**
 * IPH-06, review of 2026-12-28: the iPhone app was really closed and opened again with an update waiting. The old
 * version starts, marks the run as "the same visit" (appLock.ts) and starts over into the new one, which found that
 * mark: it took a real opening for a reload, let a phone past the Face ID lock inside its grace minutes, and could open
 * on the last page instead of Home. Run here with the REAL appLock, each start in its own fresh modules, and one
 * sessionStorage, as the phone keeps it.
 *
 * @mutate src/lib/drawAfterWaitingUpdate.ts |   nextLoadIsAFreshStart(true);\n |
 * @mutate src/lib/drawAfterWaitingUpdate.ts |       nextLoadIsAFreshStart(false);\n |
 * @mutate src/lib/appLock.ts |   if (marker === FRESH_START) return false; |   if (marker === FRESH_START) return true;
 * @mutate src/lib/nativeLaunchRoute.ts |     const restored = isContinuedAppSession ? readRestorableRoute() : null; |     const restored = readRestorableRoute();
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const restart = vi.hoisted(() => ({ now: vi.fn<() => Promise<void>>() }));
vi.mock("@/lib/ota/otaRestart", () => ({ restartIntoWaitingUpdate: restart.now }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: true, isNativeIos: true }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } }, error: null }) } } }));

/** One start of the page: new modules, the same storage. */
async function start() {
  vi.resetModules();
  const lock = await import("@/lib/appLock");
  const { drawAfterWaitingUpdate } = await import("@/lib/drawAfterWaitingUpdate");
  const { resolveNativeLaunchRoute } = await import("@/lib/nativeLaunchRoute");
  return { lock, drawAfterWaitingUpdate, opensOn: () => resolveNativeLaunchRoute("/") };
}
const updateWaits = () => localStorage.setItem("helpr_ota_waiting", JSON.stringify({ id: "b-1", version: "ota-2" }));

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  restart.now.mockReset().mockReturnValue(new Promise(() => {})); // the plugin starts the page over: nothing answers
  // Two minutes ago the member was reading Messages, with the Face ID lock on.
  const { lock } = await start();
  lock.setAppLockEnabled(true);
  lock.recordBackgroundedAt(Date.now() - 5_000);
  localStorage.setItem("lh_last_route", JSON.stringify({ p: "/messages", t: Date.now() - 120_000 }));
  sessionStorage.clear(); // and closed the app completely
});
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); });

describe("the app is opened with an update waiting", () => {
  it("the new version still asks for Face ID, and opens on Home", async () => {
    updateWaits();
    const old = await start();
    const draw = vi.fn();
    old.drawAfterWaitingUpdate(draw);
    await vi.waitFor(() => expect(restart.now).toHaveBeenCalled());
    expect(draw).not.toHaveBeenCalled();

    const fresh = await start();
    expect(fresh.lock.isContinuedAppSession).toBe(false);
    expect(fresh.lock.shouldLockOnFreshStart(), "the update let the phone past the lock").toBe(true);
    expect(await fresh.opensOn()).toBe("/home");

    // iOS reloading that page later is the same visit again.
    expect((await start()).lock.isContinuedAppSession).toBe(true);
  });

  it("a start that says 'reload' is still a fresh one when the page before it said so", async () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload" }] as unknown as PerformanceEntryList);
    (await start()).lock.nextLoadIsAFreshStart(true);
    expect((await start()).lock.isContinuedAppSession).toBe(false);
  });

  it("the update did not take over: the app is drawn, and a later reload is the same visit", async () => {
    updateWaits();
    restart.now.mockResolvedValue(undefined);
    const draw = vi.fn();
    (await start()).drawAfterWaitingUpdate(draw);
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(1));
    const again = await start();
    expect(again.lock.isContinuedAppSession).toBe(true);
    expect(await again.opensOn()).toBe("/messages");
  });

  it("no update waiting: really closed and opened again two minutes later is Home and Face ID too", async () => {
    const opened = await start();
    expect(opened.lock.shouldLockOnFreshStart()).toBe(true);
    expect(await opened.opensOn()).toBe("/home");
  });
});
