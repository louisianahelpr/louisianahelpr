/**
 * Errors the page's ENVIRONMENT throws, never a line of ours: a link-preview
 * crawler, a host app's injected bridge, a browser refusing a service worker.
 * report() (src/lib/errorLogger.ts) drops them before they reach error_logs,
 * and Sentry's beforeSend (src/lib/sentry.ts isBenignEvent) drops them too,
 * so neither the weekly Sentry report nor the prod-errors issue counts them.
 *
 * Each entry is a measured prod row (read-only SQL on error_logs, 2026-11-14,
 * the 8 days to then), not a guess at one:
 *   · "Object Not Found Matching Id:N, MethodName:update, ParamCount:4": 124
 *     rows, all guests, no stack, from just 2 guest fingerprints under 8
 *     rotating user agents, on /sponsor and /. The string is the Microsoft
 *     Outlook / Safe Links link-preview crawler's own (it scans links pasted
 *     in mail); no code of ours or our libraries contains it.
 *   · "Error invoking postMessage: Java object is gone": 5 rows from an
 *     Android in-app WebView (Q1604: Facebook's browser throws it from its own
 *     iabjs:// scripts).
 *   · "Failed to register a ServiceWorker ...": 6 rows (a 403 on /sw.js from a
 *     proxy, an Opera refusal). Offline support is an extra; the registration
 *     in main.tsx catches its own failure, this covers a cached older page.
 *   · "null is not an object (evaluating 't.themes')": 76 rows from ONE
 *     iPhone Safari visitor in 3 minutes on 2026-11-10, all unhandled
 *     rejections with no stack. Nothing we ship reads `.themes`: no source
 *     file, no dependency, and no chunk of the live build (every JS file
 *     reachable from www's index.html, fetched and searched 2026-11-14). It is
 *     an injected script (a Safari extension) on that phone.
 * Added 2026-11-29 (Q2826, Q2844, Q2850, Q2851, Q2855; read-only SQL on error_logs, the 20 days to then, user agents
 * read row by row, plus each Sentry issue's event):
 *   · "undefined is not an object (evaluating 'window.webkit.messageHandlers…')": 7 rows, every one from Facebook's
 *     or Threads' (Barcelona) iOS in-app browser, on gift-guide pages. Sentry JAVASCRIPT-60/61/64/66 name the throwing
 *     functions sendDataToNative, sendPageHideMessage and setupIosCallbackHandler, all at line 1 of the HTML page:
 *     scripts the host app injects. None of them is in src/ or the live page; the only messageHandlers read we ship
 *     is Capacitor's, which optional-chains it (e?.webkit?.messageHandlers?.bridge) and cannot throw this.
 *   · "Invalid call to runtime.sendMessage(). Tab not found.": 3 rows from iPhone Safari (a Safari web extension's
 *     own API; nothing we ship calls runtime.sendMessage), caught by our unhandledrejection handler.
 *   · "Script error.": 10 rows, every one from an Android in-app WebView (Facebook FB_IAB, Threads, a "wv" WebView) or
 *     a Fire tablet's: the browser's redacted form of an error in a CROSS-ORIGIN script, with no message, no line and
 *     no stack. Our own scripts are same-origin module scripts, which always report their real error; so a bare
 *     "Script error." is never one of ours and cannot be traced. Only the bare form matches (anchored).
 * Added 2026-12-01 (the lead's read-only SQL on error_logs, 30 days, ~/.lh-shots/prod-errors-1201/TRIAGE.md):
 *   · "ResizeObserver loop completed with undelivered notifications.": 13 rows, 3 of them from real visitors. It is
 *     the browser's notice that a resize callback changed layout and the rest waits for the next frame: nothing
 *     broke and there is no stack to trace. "ResizeObserver loop limit exceeded" is the same notice in older
 *     browsers' words (not seen in our rows; Sentry already ignores both, src/lib/sentry.ts ignoreErrors).
 */
const ENVIRONMENT_NOISE: RegExp[] = [
  /Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+/,
  /Java object is gone/,
  /Failed to register a ServiceWorker/,
  /evaluating '[a-z]\.themes'/,
  /evaluating 'window\.webkit\.messageHandlers/,
  /Invalid call to runtime\.sendMessage\(\)\. Tab not found/,
  /^(?:Error: )?Script error\.?$/,
  /ResizeObserver loop (?:limit exceeded|completed with undelivered notifications)/,
];

/** True when this message is one of the environment's own errors above. */
export function isEnvironmentNoiseMessage(message: string | null | undefined): boolean {
  if (!message) return false;
  return ENVIRONMENT_NOISE.some((re) => re.test(message));
}

/** Test seam: how many patterns there are (the guard's inventory floor). */
export const ENVIRONMENT_NOISE_COUNT = ENVIRONMENT_NOISE.length;
