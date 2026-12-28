// WHEN a downloaded live update takes over (IPH-06, audit 2026-12-27). otaUpdater.ts downloads and checks it; this file
// only decides the moment.
//
// It used to be the plugin's next(): installed the first time the app went to the background, reloading it at "/". The
// App Store build is always older than the published update, so every new member met it on their first trip to Mail,
// Photos or Maps, and came back to Home or Declutter instead of the chat or form they had left. The plugin's own
// "background" delay is no better: after one long absence it installs on the NEXT trip out, however short
// (DelayUpdateUtils.swift clears the condition on the way back in, installNext runs on the way out).
//
// So the app asks for it itself, at the two moments nobody is in the middle of anything:
//   1. a real restart, before the first screen is drawn (src/main.tsx; the launch mark is still up), so a link or a
//      phone alert that opened the app is still waiting for the new version to read it;
//   2. back after OTA_LONG_ABSENCE_MS, and only when no link or alert is taking them somewhere, nothing is typed, no
//      lock is up and no payment page is open.
// Never on a reload of the app's own page (iOS drops a page in the background and reloads it): that is the same visit.

import { parseRunningBundle } from "./otaManifest";
import { externalPageOpen } from "@/lib/externalPageReturn";
import { rememberRoute } from "@/lib/lastRoute";

/** The downloaded update waiting for its moment: {id, version}. drawAfterWaitingUpdate.ts reads this key by name. */
export const OTA_WAITING_KEY = "helpr_ota_waiting";
export const OTA_LONG_ABSENCE_MS = 30 * 60 * 1000;
/** How long a link or a tapped alert has to say where it is going, once the app is back. */
const STEER_MS = 700;
/** A restart that has not happened by now is not going to: carry on with this version. */
const GIVE_UP_MS = 4_000;

export function setWaitingUpdate(update: { id: string; version: string }): void {
  try {
    localStorage.setItem(OTA_WAITING_KEY, JSON.stringify(update));
  } catch {
    // Storage refused: the update is found, already downloaded, by the next start's check.
  }
}

function takeWaitingUpdate(): { id: string; version: string } | null {
  try {
    const raw = localStorage.getItem(OTA_WAITING_KEY);
    // Taken, not read: whatever happens next, a version that cannot start is never tried in a circle.
    localStorage.removeItem(OTA_WAITING_KEY);
    const u = JSON.parse(raw ?? "null") as { id?: unknown; version?: unknown } | null;
    if (typeof u?.id !== "string" || typeof u.version !== "string") return null;
    // A newer App Store build may have arrived since: never go back to an older version.
    return parseRunningBundle(u.version.replace(/^ota-/, "")) > parseRunningBundle(__OTA_BUNDLE__) ? { id: u.id, version: u.version } : null;
  } catch {
    return null; // unreadable: nothing is waiting
  }
}

/** Restart into the waiting update. Resolves only when that did not happen, so the caller carries on. */
export async function restartIntoWaitingUpdate(): Promise<void> {
  const update = takeWaitingUpdate();
  if (!update) return;
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    // set() answers by reloading the page; nothing after it runs when it worked.
    await Promise.race([
      CapacitorUpdater.set({ id: update.id }).then(() => new Promise<void>((r) => { setTimeout(r, GIVE_UP_MS); })),
      new Promise<void>((r) => { setTimeout(r, GIVE_UP_MS); }),
    ]);
  } catch (err) {
    console.warn("[ota] could not restart into the waiting update", err);
  }
}

const where = () => window.location.pathname + window.location.search;

/** Back in the app after `awayMs`. Restarts into a waiting update only when that takes nothing away. */
export async function restartAfterLongAbsence(awayMs: number): Promise<void> {
  if (awayMs < OTA_LONG_ABSENCE_MS || !localStorage.getItem(OTA_WAITING_KEY)) return;
  const before = where();
  await new Promise<void>((r) => { setTimeout(r, STEER_MS); });
  if (where() !== before) return; // a link or an alert is taking them somewhere
  if (externalPageOpen() || document.documentElement.hasAttribute("data-app-covered")) return;
  const { pageHasUnsavedInput } = await import("../shakeToReport");
  if (pageHasUnsavedInput()) return;
  // The remembered page is good for 3 minutes and they were away far longer: they are on it now, so it counts from now.
  rememberRoute(before);
  await restartIntoWaitingUpdate();
}
