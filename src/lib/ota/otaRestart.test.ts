/**
 * IPH-06 (audit 2026-12-27): when a downloaded live update takes over. It used to be the plugin's next(), which installs
 * the first time the app is left, for however short a moment, and starts it over at "/".
 *
 *  - never next(): only our own two moments (a real restart; back after a long time away);
 *  - a long absence restarts only when that takes nothing away: no link or alert steering, nothing typed, no lock up, no
 *    payment page open;
 *  - an update is tried once, and never goes back to an older version than the one running;
 *  - src/main.tsx does it before the first screen is drawn, only on a real restart, and draws the app if it did not happen.
 *
 * @mutate src/lib/ota/otaRestart.ts |   if (where() !== before) return; |
 * @mutate src/lib/ota/otaRestart.ts |   rememberRoute(before); |
 * @mutate src/lib/ota/otaRestart.ts |   if (pageHasUnsavedInput()) return; |
 * @mutate src/lib/ota/otaRestart.ts |   if (externalPageOpen() \|\| document.documentElement.hasAttribute("data-app-covered")) return; |
 * @mutate src/lib/ota/otaRestart.ts |   if (awayMs < OTA_LONG_ABSENCE_MS \|\| |   if (
 * @mutate src/lib/ota/otaRestart.ts |     localStorage.removeItem(OTA_WAITING_KEY); |
 * @mutate src/lib/ota/otaUpdater.ts |     setWaitingUpdate({ id: bundle.id, version: manifest.version }); |     await CapacitorUpdater.next({ id: bundle.id });
 * @mutate src/lib/drawAfterWaitingUpdate.ts |   if (!isNativeIos \|\| isContinuedAppSession \|\| !updateIsWaiting()) { |   if (!isNativeIos \|\| !updateIsWaiting()) {
 * @mutate src/lib/drawAfterWaitingUpdate.ts |       draw();\n    }); |     });
 * @mutate src/main.tsx |   drawAfterWaitingUpdate(draw); |   draw();
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";
import { waitForExternalPage } from "@/lib/externalPageReturn";
import { readRestorableRoute, rememberRoute } from "@/lib/lastRoute";
import { OTA_LONG_ABSENCE_MS, OTA_WAITING_KEY, restartAfterLongAbsence, restartIntoWaitingUpdate, setWaitingUpdate } from "./otaRestart";

const plugin = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock("@capgo/capacitor-updater", () => ({ CapacitorUpdater: plugin }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const RUNNING = 20261220000000;
const wait = (bundle = RUNNING + 1) => setWaitingUpdate({ id: "b-1", version: `ota-${bundle}` });
/** Runs a restart to its end: the plugin's reload never comes in a test, so its own time limits run out. */
async function settled(run: () => Promise<void>) {
  let over = false;
  const done = run().finally(() => { over = true; });
  while (!over) {
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(1_000);
  }
  await done;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("__OTA_BUNDLE__", String(RUNNING));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.clear();
  plugin.set.mockReset().mockResolvedValue(undefined);
  window.history.replaceState(null, "", "/jobs");
  document.body.innerHTML = "";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-app-covered");
});

describe("a real restart", () => {
  it("restarts into the waiting update, once", async () => {
    wait();
    await settled(restartIntoWaitingUpdate);
    expect(plugin.set.mock.calls).toEqual([[{ id: "b-1" }]]);
    await settled(restartIntoWaitingUpdate);
    expect(plugin.set, "a version that did not start was tried again").toHaveBeenCalledTimes(1);
  });

  it("nothing waiting, an older version waiting, or a refusal: the app carries on", async () => {
    await settled(restartIntoWaitingUpdate);
    wait(RUNNING - 1);
    await settled(restartIntoWaitingUpdate);
    expect(plugin.set).not.toHaveBeenCalled();
    wait();
    plugin.set.mockRejectedValueOnce(new Error("Update failed, id b-1 doesn't exist"));
    await expect(settled(restartIntoWaitingUpdate)).resolves.toBeUndefined();
  });

  describe("before the first screen (src/main.tsx)", () => {
    const boot = async (is: { ios?: boolean; sameVisit?: boolean }) => {
      vi.resetModules();
      vi.doMock("@/lib/nativeInit", () => ({ isNativeIos: is.ios ?? true }));
      vi.doMock("@/lib/appLock", () => ({ isContinuedAppSession: is.sameVisit ?? false, nextLoadIsAFreshStart: () => {} })); // the real one: updateRestartAsksForFaceId.test.ts
      const draw = vi.fn();
      const { drawAfterWaitingUpdate } = await import("@/lib/drawAfterWaitingUpdate");
      drawAfterWaitingUpdate(draw);
      return draw;
    };
    afterEach(() => { vi.doUnmock("@/lib/nativeInit"); vi.doUnmock("@/lib/appLock"); vi.resetModules(); });

    it("a real restart with an update waiting: the update goes first, and the app is drawn when it did not take over", async () => {
      vi.useRealTimers();
      wait();
      plugin.set.mockRejectedValueOnce(new Error("Update failed"));
      const draw = await boot({});
      expect(draw).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(1));
      expect(plugin.set).toHaveBeenCalledWith({ id: "b-1" });
    });

    it.each([["nothing is waiting", {}, false], ["a reload within the same visit", { sameVisit: true }, true], ["not the iPhone app", { ios: false }, true]] as const)("%s: drawn at once, no restart", async (_name, is, waiting) => {
      if (waiting) wait();
      const draw = await boot(is);
      expect(draw).toHaveBeenCalledTimes(1);
      expect(plugin.set).not.toHaveBeenCalled();
    });

    it("main.tsx draws through it, and it reads the updater's own key", () => {
      const main = blankComments(readFileSync("src/main.tsx", "utf8"));
      expect(main.length, "the real entry file was read").toBeGreaterThan(1_000);
      expect(main).toMatch(/\} else \{\s*drawAfterWaitingUpdate\(draw\);\s*\}/);
      expect(blankComments(readFileSync("src/lib/drawAfterWaitingUpdate.ts", "utf8"))).toContain(`localStorage.getItem("${OTA_WAITING_KEY}")`);
    });
  });
});

describe("back in the app", () => {
  const LONG = OTA_LONG_ABSENCE_MS + 1;
  const back = (ms: number, meanwhile?: () => void) => settled(() => {
    const r = restartAfterLongAbsence(ms);
    meanwhile?.();
    return r;
  });

  it("a trip to Mail, Photos or Maps changes nothing, and the update still waits", async () => {
    wait();
    await back(5 * 60_000);
    expect(plugin.set).not.toHaveBeenCalled();
    expect(localStorage.getItem(OTA_WAITING_KEY)).not.toBeNull();
  });

  it("a long absence with nothing on the go takes it, and they come back to the page they were on", async () => {
    wait();
    window.history.replaceState(null, "", "/posts?status=waiting");
    rememberRoute("/posts?status=waiting");
    vi.setSystemTime(Date.now() + LONG);
    expect(readRestorableRoute(), "the premise: the remembered page is out of date by then").toBeNull();
    await back(LONG);
    expect(plugin.set).toHaveBeenCalledTimes(1);
    expect(readRestorableRoute()).toBe("/posts?status=waiting");
  });

  it.each([
    ["a link or an alert is taking them somewhere", () => window.history.replaceState(null, "", "/jobs/1")],
    ["they typed something", () => { document.body.innerHTML = "<textarea>Hi, are you free</textarea>"; }],
    ["the Face ID lock is up", () => document.documentElement.setAttribute("data-app-covered", "")],
  ])("a long absence, but %s: not now", async (_what, meanwhile) => {
    wait();
    await back(LONG, meanwhile);
    expect(plugin.set).not.toHaveBeenCalled();
    expect(localStorage.getItem(OTA_WAITING_KEY)).not.toBeNull();
  });

  it("a long absence in a chat or on Post a job: not now", async () => {
    for (const page of ["/messages", "/post-job"]) {
      wait();
      window.history.replaceState(null, "", page);
      await back(LONG);
    }
    expect(plugin.set).not.toHaveBeenCalled();
  });

  it("a long absence with Stripe's page open: not now", async () => {
    wait();
    const stop = waitForExternalPage(() => {});
    await back(LONG);
    stop();
    expect(plugin.set).not.toHaveBeenCalled();
  });
});
