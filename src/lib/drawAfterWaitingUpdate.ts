import { backgroundImport } from "./chunkReload";
import { isContinuedAppSession, nextLoadIsAFreshStart } from "./appLock";
import { isNativeIos } from "./nativeInit";

/** OTA_WAITING_KEY (ota/otaRestart.ts), by name: that file is not on every page's boot. */
function updateIsWaiting(): boolean {
  try {
    return localStorage.getItem("helpr_ota_waiting") !== null;
  } catch {
    return false; // storage refused: start as usual
  }
}

/**
 * Draws the app. IPH-06 (audit 2026-12-27): when the iPhone app was really restarted with a downloaded update waiting,
 * the update takes over first, under the launch mark and before anything is on screen; the app is drawn here only if
 * that did not happen. Everywhere else, and on a reload within the same visit, it is drawn at once.
 */
export function drawAfterWaitingUpdate(draw: () => void): void {
  if (!isNativeIos || isContinuedAppSession || !updateIsWaiting()) {
    draw();
    return;
  }
  // The new version must not take this for a reload within the same visit: that would skip the Face ID lock.
  nextLoadIsAFreshStart(true);
  void backgroundImport(() => import("./ota/otaRestart"), "boot-ota-restart")
    .then((m) => m.restartIntoWaitingUpdate())
    .catch((err) => console.warn("[ota] could not load the restart", err))
    .finally(() => {
      nextLoadIsAFreshStart(false);
      draw();
    });
}
