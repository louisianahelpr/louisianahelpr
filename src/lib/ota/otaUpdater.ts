// Self-hosted OTA updates: the wiring half (iOS app only).
//
// Loaded by src/main.tsx with a dynamic import, only on native iOS, so the
// website never downloads this module or the plugin. The pure decisions live
// in ./otaManifest.ts (unit-tested). How it works and how to release:
// docs/OTA_UPDATES.md.
//
// Flow on cold start, and on resume at most every OTA_RESUME_THROTTLE_MS:
//   notifyAppReady()  -> tells the plugin this bundle booted. If a new bundle
//                        never gets here within appReadyTimeout, the plugin
//                        rolls back to the last good bundle on its own.
//   getFailedUpdate() -> the version that rolled back, remembered here so it is
//                        never downloaded again (IOS-10)
//   fetch manifest    -> HTTPS, our domain, no cache
//   parse + verify    -> shape, signature (fail closed), min native build, newer
//   download          -> per-file; the plugin hashes each file natively, reuses
//                        any file the store build already has, refuses a mismatch
//   setWaitingUpdate() -> applied on the next real restart, or after a long
//                        time away (./otaRestart.ts, IPH-06)
//
// Each step that did something, and each one that failed with its reason, is an
// `app_live_update` analytics event (IOS-06: a phone sat on a 15-day-old bundle
// through four openings, and every failure was only a console.warn nobody saw).

// First-party fallbacks for iOS 15 (its own file; this module is the one that always loads in the iPhone app only).
import "../olderIosFallbacks";
import { track } from "../analytics";
import { nextLoadIsAFreshStart } from "../appLock";
import {
  OTA_MANIFEST_URL,
  decideOtaUpdate,
  parseOtaManifest,
  parseRunningBundle,
  toPluginManifest,
  verifyOtaManifest,
} from "./otaManifest";
import { restartAfterLongAbsence, setWaitingUpdate } from "./otaRestart";
import { raceVisibleDeadlineAbortable } from "../visibleDeadline";

export const OTA_RESUME_THROTTLE_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
/** Versions that failed to start on this phone (JSON array, newest last). */
export const OTA_FAILED_KEY = "helpr_ota_failed";
/** The version queued last, so the boot that runs it can say it was applied. */
export const OTA_QUEUED_KEY = "helpr_ota_queued";

/** What one check came to. "none": there is nothing this phone should install. "failed": it could not be fetched, so a later try may work. */
type CheckResult = { outcome: "ready"; id: string } | { outcome: "none" | "failed" };

type Step = "downloading" | "queued" | "applied" | "failed" | "skipped";

let lastCheckAt = 0;
let checking: Promise<CheckResult> | null = null;

const errorText = (err: unknown): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return (typeof message === "string" ? message : String(err)).slice(0, 200);
};

/** One step of an update, for the "which phones are stuck, and why" question. */
function note(step: Step, props: { version?: string; reason?: string } = {}): void {
  if (step === "failed") console.warn("[ota]", props.reason);
  track("app_live_update", { step, running: __OTA_BUNDLE__, ...props });
}

function readFailed(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(OTA_FAILED_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    // Unreadable or malformed: nothing known to have failed. The plugin still rolls a bad bundle back.
    return [];
  }
}

function remember(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage refused: the update still works, only this record is lost.
  }
}

/** What the last start left behind: a bundle that rolled back, or a queued one now running. */
async function noteLastStart(): Promise<void> {
  const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
  // Cleared by this read. The plugin deletes the failed bundle (autoDeleteFailed), so list() no longer shows it.
  const failed = await CapacitorUpdater.getFailedUpdate();
  const version = failed?.bundle?.version;
  if (version) {
    remember(OTA_FAILED_KEY, JSON.stringify([...readFailed().filter((v) => v !== version), version].slice(-10)));
    note("failed", { version, reason: "did not start; rolled back" });
  }
  let queued: string | null = null;
  try {
    queued = localStorage.getItem(OTA_QUEUED_KEY);
  } catch {
    // Storage refused: no "applied" event for this start.
  }
  if (queued && queued === `ota-${__OTA_BUNDLE__}`) {
    remember(OTA_QUEUED_KEY, null);
    note("applied", { version: queued });
  }
}

/** Download the published bundle when it should replace this one, and queue it. */
async function getPublishedUpdate(): Promise<CheckResult> {
  let version: string | undefined;
  try {
    // The deadline counts only visible time (src/lib/visibleDeadline.ts): this check runs on
    // launch and resume, and a page frozen mid-read must not count as a timeout. A timeout
    // throws into the catch below, which leaves the current bundle running.
    const res = await raceVisibleDeadlineAbortable(
      (signal) => fetch(OTA_MANIFEST_URL, { cache: "no-store", signal, credentials: "omit" }),
      FETCH_TIMEOUT_MS,
      "[ota] manifest fetch timed out",
    );
    if (res.status === 404) return { outcome: "none" }; // nothing published yet
    if (!res.ok) {
      note("failed", { reason: `manifest fetch returned ${res.status}` });
      return { outcome: "failed" };
    }
    const raw: unknown = await res.json();

    const manifest = parseOtaManifest(raw);
    if (!manifest) {
      note("failed", { reason: "manifest rejected: bad shape" });
      return { outcome: "failed" };
    }
    version = manifest.version;
    const verified = await verifyOtaManifest(manifest, globalThis.crypto?.subtle);
    if (!verified) {
      note("failed", { version, reason: "manifest rejected: signature did not verify" });
      return { outcome: "failed" };
    }

    const [{ App }, { CapacitorUpdater }] = await Promise.all([
      import("@capacitor/app"),
      import("@capgo/capacitor-updater"),
    ]);
    const info = await App.getInfo();
    const { bundles } = await CapacitorUpdater.list();
    const decision = decideOtaUpdate(manifest, {
      runningBundle: parseRunningBundle(__OTA_BUNDLE__),
      nativeBuild: info.build,
      failedVersions: [...readFailed(), ...bundles.filter((b) => b.status === "error").map((b) => b.version)],
    });
    if (!decision.install) {
      // "not-newer" is the everyday answer: this phone runs the published bundle.
      if (decision.reason !== "not-newer") note("skipped", { version, reason: decision.reason });
      return { outcome: "none" };
    }

    // Already downloaded on an earlier check: just queue it again. The plugin calls a finished download, and a queued
    // bundle, "pending" until its first start; "success" comes after. One that did not start was skipped above.
    let bundle = bundles.find((b) => b.version === manifest.version && (b.status === "success" || b.status === "pending"));
    if (!bundle) {
      note("downloading", { version });
      bundle = await CapacitorUpdater.download({
        // Required by the plugin's bridge even in manifest mode, where each
        // file downloads from its own (signed, same-origin) url instead.
        url: OTA_MANIFEST_URL,
        version: manifest.version,
        manifest: toPluginManifest(manifest),
      });
      note("queued", { version });
    }
    // Never next(): the plugin would install it the next time the app is left, for however short a moment (IPH-06).
    setWaitingUpdate({ id: bundle.id, version: manifest.version });
    remember(OTA_QUEUED_KEY, manifest.version);
    return { outcome: "ready", id: bundle.id };
  } catch (err) {
    // A failed check leaves the current bundle running; the next start retries.
    note("failed", { version, reason: errorText(err) });
    return { outcome: "failed" };
  }
}

/** One check at a time: a second caller waits for the one under way. */
function checkForUpdate(): Promise<CheckResult> {
  if (!checking) {
    lastCheckAt = Date.now();
    checking = getPublishedUpdate().finally(() => {
      checking = null;
    });
  }
  return checking;
}

/**
 * Install the published bundle now and restart into it (ForceUpdateScreen, IOS-03: this bundle is too old for the
 * database and the App Store may have nothing newer). "restarting": the app is restarting into it. "none": there is no
 * update to install. "failed": there may be one and this phone could not get it (no signal, a server error, a file that
 * did not download), so it is worth another try.
 */
export async function applyPublishedUpdateNow(): Promise<"restarting" | "none" | "failed"> {
  const check = await checkForUpdate();
  if (check.outcome !== "ready") return check.outcome;
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    // The app starts over on a screen that hides the lock (ForceUpdateScreen): it asks for Face ID, as any opening does.
    nextLoadIsAFreshStart(true);
    await CapacitorUpdater.set({ id: check.id });
  } catch (err) {
    nextLoadIsAFreshStart(false);
    // Sent as an app_live_update event; the screen offers another try.
    note("failed", { reason: `restart: ${errorText(err)}` });
    return "failed";
  }
  return "restarting";
}

/** Call once per launch, after React has mounted. */
export async function initOta(): Promise<void> {
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    await CapacitorUpdater.notifyAppReady();
  } catch (err) {
    // Without notifyAppReady the plugin rolls this bundle back, which is the
    // safe outcome; the event says which phones it happens on.
    note("failed", { reason: `notifyAppReady: ${errorText(err)}` });
    return;
  }
  try {
    // Before the check: a bundle that just rolled back must be skipped by it.
    await noteLastStart();
  } catch (err) {
    console.warn("[ota] could not read the last update's outcome", err);
  }
  void checkForUpdate();
  try {
    const { App } = await import("@capacitor/app");
    let leftAt: number | null = null;
    await App.addListener("pause", () => {
      leftAt = Date.now();
    });
    await App.addListener("resume", () => {
      const awayMs = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      restartAfterLongAbsence(awayMs).catch((err: unknown) => console.warn("[ota] could not restart after a long absence", err));
      if (Date.now() - lastCheckAt >= OTA_RESUME_THROTTLE_MS) void checkForUpdate();
    });
  } catch (err) {
    console.warn("[ota] resume listener failed", err);
  }
}
