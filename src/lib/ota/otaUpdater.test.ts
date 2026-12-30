/**
 * The iPhone app's live updater against a stand-in plugin (audit 2026-12-25).
 *
 *   IOS-10 a version that failed to start is remembered and never downloaded again. The plugin deletes the failed bundle
 *          (autoDeleteFailed), so its own list no longer shows it, and the same broken update used to download again.
 *   IOS-06 every step that did something, and every failure with its reason, is an app_live_update event. Failures were
 *          only console.warn, so a phone stuck on a 15-day-old bundle left no trace of why.
 *   IOS-03 applyPublishedUpdateNow() installs at once and says whether the app is restarting, there is nothing to
 *          install, or the update could not be fetched (ForceUpdateScreen tries that one again).
 *          An update already on the phone is applied, not downloaded again: plugin 8.54.2 calls it "pending" until its
 *          first start (CapgoUpdater.swift, downloadManifest and setNextBundle), and so does the stand-in here.
 *
 * @mutate src/lib/ota/otaUpdater.ts |       failedVersions: [...readFailed(), ...bundles |       failedVersions: [...bundles
 * @mutate src/lib/ota/otaUpdater.ts |     await noteLastStart(); |     void noteLastStart;
 * @mutate src/lib/ota/otaUpdater.ts |     note("failed", { version, reason: errorText(err) }); |     void err;
 * @mutate src/lib/ota/otaUpdater.ts |     note("applied", { version: queued }); |     void 0;
 * @mutate src/lib/ota/otaUpdater.ts |   if (check.outcome !== "ready") return check.outcome; |   if (check.outcome !== "ready") return "none";
 * @mutate src/lib/ota/otaUpdater.ts | (b.status === "success" \|\| b.status === "pending") | b.status === "success"
 * @mutate src/lib/ota/otaUpdater.ts |   note("started", { build, first: reported !== __OTA_BUNDLE__ }); |   void build;
 * @mutate src/lib/ota/otaUpdater.ts |   remember(OTA_REPORTED_KEY, __OTA_BUNDLE__); |   void remember;
 * @mutate src/lib/ota/otaUpdater.ts |       safeStorage.setItem(OTA_DOWNLOADING_KEY, "1"); |       void safeStorage;
 * @mutate src/lib/ota/otaUpdater.ts |         safeStorage.removeItem(OTA_DOWNLOADING_KEY); |         void 0;
 * @mutate src/lib/ota/otaUpdater.ts | (lastCheckFailed ? OTA_RETRY_AFTER_FAILURE_MS : OTA_RESUME_THROTTLE_MS) | OTA_RESUME_THROTTLE_MS
 * @mutate src/lib/ota/otaUpdater.ts |   if (!checking) { |   if (checking \|\| !checking) {
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUNNING = 20261220000000;
const NEWER = 20261225000000;
type Bundle = { id: string; version: string; status: string };

const plugin = vi.hoisted(() => ({
  notifyAppReady: vi.fn(),
  getFailedUpdate: vi.fn(),
  list: vi.fn(),
  download: vi.fn(),
  next: vi.fn(),
  set: vi.fn(),
}));
const track = vi.hoisted(() => vi.fn());
const appEvents = vi.hoisted(() => ({}) as Record<string, () => void>);
vi.mock("@capgo/capacitor-updater", () => ({ CapacitorUpdater: plugin }));
vi.mock("@capacitor/app", () => ({ App: { getInfo: async () => ({ build: "9301" }), addListener: async (name: string, fn: () => void) => { appEvents[name] = fn; return { remove: () => {} }; } } }));
vi.mock("../analytics", () => ({ track }));
vi.mock("./otaManifest", async (orig) => ({ ...(await orig<typeof import("./otaManifest")>()), verifyOtaManifest: async () => signatureOk }));

let signatureOk = true;
let bundles: Bundle[] = [];
const manifest = (bundle = NEWER) => ({
  platform: "ios", bundle, version: `ota-${bundle}`, minNativeBuild: 8901, filesSha256: "a".repeat(64), sig: "AAAA",
  files: [{ name: "index.html", sha256: "b".repeat(64), url: "https://www.louisianahelpr.com/ota/ios/files/x" }],
});
type Sent = { step: string; running?: string; reason?: string; version?: string; build?: string; first?: boolean };
const sent = () => track.mock.calls.filter((c) => c[0] === "app_live_update").map((c) => c[1] as Sent);
/** What the update did; the "started" row of every start is asserted on its own. */
const steps = () => sent().filter((s) => s.step !== "started");
const starts = () => sent().filter((s) => s.step === "started");

const waiting = () => JSON.parse(localStorage.getItem("helpr_ota_waiting") ?? "null") as { id: string; version: string } | null;

/** A fresh launch: module state gone, the phone's storage kept. */
async function launch() {
  vi.resetModules();
  return import("./otaUpdater");
}
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  vi.stubGlobal("__OTA_BUNDLE__", String(RUNNING));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.clear();
  track.mockReset();
  signatureOk = true;
  bundles = [];
  for (const f of Object.values(plugin)) f.mockReset();
  plugin.notifyAppReady.mockResolvedValue({});
  plugin.getFailedUpdate.mockResolvedValue(null);
  plugin.list.mockImplementation(async () => ({ bundles }));
  plugin.download.mockImplementation(async ({ version }: { version: string }) => {
    // Listed from the start, as the plugin does; finished a moment later.
    const b = { id: `b-${bundles.length + 1}`, version, status: "downloading" };
    bundles.push(b);
    await new Promise((r) => setTimeout(r, 5));
    b.status = "pending";
    return b;
  });
  plugin.next.mockResolvedValue({});
  plugin.set.mockResolvedValue(undefined);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(manifest()))));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a live update", () => {
  it("downloads a newer bundle, queues it, and says so", async () => {
    await (await launch()).initOta();
    await settle();
    // IPH-06: it waits for its moment (otaRestart.ts). next() would install it the next time the app is left.
    expect(waiting()).toEqual({ id: "b-1", version: `ota-${NEWER}` });
    expect(plugin.next).not.toHaveBeenCalled();
    expect(plugin.set).not.toHaveBeenCalled();
    expect(steps().map((s) => s.step)).toEqual(["downloading", "queued"]);
  });

  it("the start that runs the queued bundle says it was applied, once", async () => {
    await (await launch()).initOta();
    await settle();
    track.mockReset();
    vi.stubGlobal("__OTA_BUNDLE__", String(NEWER));
    await (await launch()).initOta();
    await settle();
    expect(steps()).toEqual([expect.objectContaining({ step: "applied", version: `ota-${NEWER}` })]);
    track.mockReset();
    await (await launch()).initOta();
    await settle();
    expect(steps()).toEqual([]);
  });

  it("IOS-10: a version that failed to start is never downloaded again, on this start or a later one", async () => {
    // The plugin reports it once, and its list is already empty.
    plugin.getFailedUpdate.mockResolvedValueOnce({ bundle: { id: "b-1", version: `ota-${NEWER}`, status: "error" } });
    await (await launch()).initOta();
    await settle();
    await (await launch()).initOta();
    await settle();
    expect(plugin.download).not.toHaveBeenCalled();
    expect(steps().map((s) => [s.step, s.reason])).toEqual([
      ["failed", "did not start; rolled back"],
      ["skipped", "already-failed"],
      ["skipped", "already-failed"],
    ]);
    // The next one published is still taken.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(manifest(NEWER + 1)))));
    await (await launch()).initOta();
    await settle();
    expect(plugin.download).toHaveBeenCalledTimes(1);
  });

  it("IOS-06: every failure leaves its reason", async () => {
    const cases: Array<[string, () => void, RegExp]> = [
      ["download", () => plugin.download.mockRejectedValueOnce(new Error("Failed to download: assets/a.js")), /Failed to download: assets\/a\.js/],
      ["offline", () => vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Load failed"); })), /Load failed/],
      ["site down", () => vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 }))), /503/],
      ["bad shape", () => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}"))), /bad shape/],
      ["bad signature", () => { signatureOk = false; }, /signature did not verify/],
    ];
    for (const [what, arrange, reason] of cases) {
      track.mockReset();
      signatureOk = true;
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(manifest()))));
      arrange();
      await (await launch()).initOta();
      await settle();
      const failed = steps().filter((s) => s.step === "failed");
      expect(failed, what).toHaveLength(1);
      expect(failed[0].reason, what).toMatch(reason);
      expect(waiting(), what).toBeNull();
    }
  });

  it("every start says which bundle it runs, and the first start of each bundle is marked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(manifest(RUNNING)))));
    for (let i = 0; i < 2; i++) {
      await (await launch()).initOta();
      await settle();
    }
    vi.stubGlobal("__OTA_BUNDLE__", String(NEWER));
    await (await launch()).initOta();
    await settle();
    expect(starts().map((s) => [s.running, s.build, s.first])).toEqual([
      [String(RUNNING), "9301", true],
      [String(RUNNING), "9301", false],
      [String(NEWER), "9301", true],
    ]);
  });

  it("says files are coming while they are, so the app can ask iOS for time to finish them", async () => {
    const seen: Array<string | null> = [];
    const flag = () => localStorage.getItem("helpr_ota_downloading");
    plugin.download.mockImplementationOnce(async () => { seen.push(flag()); throw new Error("The network connection was lost."); });
    await (await launch()).initOta();
    await settle();
    expect(seen).toEqual(["1"]);
    expect(flag()).toBeNull();
    // AppDelegate.swift reads the same key, where Capacitor Preferences stores it, and gives the time back.
    const native = readFileSync("ios/App/App/AppDelegate.swift", "utf8");
    expect(native).toMatch(/forKey: "CapacitorStorage\.helpr_ota_downloading"\) != nil else \{ return \}\s+updateDownloadTask = application\.beginBackgroundTask/);
    expect(native).toMatch(/func applicationWillEnterForeground\(_ application: UIApplication\) \{\s+endUpdateDownloadTask\(\)/);
  });

  it("a download that failed is tried again when they come back a minute later, not 6 hours later", async () => {
    plugin.download.mockRejectedValueOnce(new Error("The network connection was lost."));
    await (await launch()).initOta();
    await settle();
    const t = Date.now();
    const clock = vi.spyOn(Date, "now");
    clock.mockReturnValue(t + 30_000);
    appEvents.resume();
    await settle();
    expect(plugin.download).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(t + 61_000);
    appEvents.resume();
    await settle();
    expect(plugin.download).toHaveBeenCalledTimes(2);
    // It worked, so the next look is hours away again.
    clock.mockReturnValue(t + 200_000);
    appEvents.resume();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("the everyday answer, already on the published bundle, sends nothing more", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(manifest(RUNNING)))));
    await (await launch()).initOta();
    await settle();
    expect(steps()).toEqual([]);
  });

  it("IOS-03: applyPublishedUpdateNow restarts into the bundle, sharing a check already under way", async () => {
    const m = await launch();
    await m.initOta(); // its background check is still running
    expect(await m.applyPublishedUpdateNow()).toBe("restarting");
    expect(plugin.download).toHaveBeenCalledTimes(1);
    expect(plugin.set).toHaveBeenCalledWith({ id: "b-1" });
  });

  it("IOS-03: an update already downloaded and queued is applied, not downloaded again", async () => {
    const m = await launch();
    await m.initOta();
    await settle(); // the background check is over, and the bundle waits as "pending"
    expect(bundles).toEqual([{ id: "b-1", version: `ota-${NEWER}`, status: "pending" }]);
    expect(await m.applyPublishedUpdateNow()).toBe("restarting");
    expect(plugin.set).toHaveBeenCalledWith({ id: "b-1" });
    expect(plugin.download).toHaveBeenCalledTimes(1);
    // One download, one record of it (IOS-06).
    expect(steps().map((s) => s.step)).toEqual(["downloading", "queued"]);
  });

  it("a download the app was closed in the middle of is started over", async () => {
    bundles = [{ id: "half", version: `ota-${NEWER}`, status: "downloading" }];
    await (await launch()).initOta();
    await settle();
    expect(plugin.download).toHaveBeenCalledTimes(1);
    expect(waiting()?.id).toBe("b-2");
  });

  it("IOS-03: nothing to install is told apart from an update it could not get", async () => {
    const serve = (make: () => Response) => () => vi.stubGlobal("fetch", vi.fn(async () => make()));
    const cases: Array<[string, () => void, "none" | "failed"]> = [
      ["already on the published bundle", serve(() => new Response(JSON.stringify(manifest(RUNNING)))), "none"],
      ["nothing published", serve(() => new Response("", { status: 404 })), "none"],
      ["the app is too old for it", serve(() => new Response(JSON.stringify({ ...manifest(), minNativeBuild: 9999 }))), "none"],
      ["it failed to start before", () => localStorage.setItem("helpr_ota_failed", JSON.stringify([`ota-${NEWER}`])), "none"],
      ["offline", () => vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Load failed"); })), "failed"],
      ["site down", serve(() => new Response("", { status: 503 })), "failed"],
      ["a Wi-Fi sign-in page instead", serve(() => new Response("<html>")), "failed"],
      ["a file did not download", () => plugin.download.mockRejectedValueOnce(new Error("Failed to download")), "failed"],
      ["the restart was refused", () => plugin.set.mockRejectedValueOnce(new Error("Update failed")), "failed"],
    ];
    for (const [what, arrange, outcome] of cases) {
      localStorage.clear();
      bundles = [];
      track.mockReset();
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(manifest()))));
      arrange();
      expect(await (await launch()).applyPublishedUpdateNow(), what).toBe(outcome);
      expect(steps().filter((s) => s.step === "failed"), what).toHaveLength(outcome === "failed" ? 1 : 0);
    }
  });

  it("IOS-03: a second try after a dropped connection gets the update", async () => {
    const m = await launch();
    plugin.download.mockRejectedValueOnce(new Error("The network connection was lost."));
    expect(await m.applyPublishedUpdateNow()).toBe("failed");
    expect(await m.applyPublishedUpdateNow()).toBe("restarting");
    expect(plugin.set).toHaveBeenCalledTimes(1);
  });
});
