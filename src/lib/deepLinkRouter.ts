/**
 * The ONE place an inbound native URL becomes a navigation (NB-017).
 *
 * A URL reaches the app two ways, and both go through `routeIncomingUrl`:
 *
 *   1. `App.addListener("appUrlOpen")` — a Universal Link or a `helpr://`
 *      Stripe return while the process is alive. On iOS the plugin notifies
 *      with `retainUntilConsumed: true`, so a URL that arrived before this
 *      listener existed (a COLD START from the link) is replayed to it the
 *      moment it attaches.
 *   2. `App.getLaunchUrl()` — read once at boot. On iOS it returns
 *      `ApplicationDelegateProxy.shared.lastURL`: the last URL opened, which on
 *      a cold start is the same URL the retained `appUrlOpen` replays. On
 *      Android it is the launch intent's data, which `appUrlOpen` does not
 *      replay.
 *
 * So on an iOS cold start the SAME URL arrives twice, in either order. Before
 * this module both copies ran the whole handler: two `Browser.close()` calls
 * and two `navigate()`s (a duplicate history entry — Back went nowhere). The
 * pair is collapsed here: a launch read and an `appUrlOpen` for the same URL
 * within LAUNCH_TWIN_WINDOW_MS are one delivery. Two taps of the same link
 * (both `appUrlOpen`) are two deliveries and both route.
 *
 * WHY THIS IS NOT INSIDE THE PUSH SETUP ANY MORE. The listener used to be
 * attached at the END of `useNativePushSetup`'s single try block, behind six
 * awaited push-plugin calls. Any throw above it (plugin import, an
 * addListener, checkPermissions) skipped deep-link registration for the life
 * of the process — no Universal Links, no Stripe hand-back — with one
 * `useNativePushSetup` error_logs row as the only trace. `startDeepLinkRouting`
 * owns its own chain and its own try, and is started before push setup.
 *
 * Never `await` a Capacitor plugin object (CLAUDE.md, thenable assimilation):
 * the plugin is always destructured from the dynamic import.
 */
import { Browser } from "@capacitor/browser";
import { track, AhaEvent } from "@/lib/analytics";
import { report } from "@/lib/errorLogger";
import { normalizeDeepLinkUrl, NATIVE_RETURN_SCHEME } from "@/lib/deepLinkRoute";
import { holdLinkSecrets } from "@/lib/linkSecrets";
import { bareAddress } from "@/lib/redactInviteToken";
import { claimDeepLinkLaunch } from "@/lib/nativeLaunchMutex";
import { endExternalPage } from "@/lib/externalPageReturn";

type DeepLinkSource = "launch" | "appUrlOpen";

/**
 * How long after one delivery its twin from the OTHER source is still "the
 * same delivery". Both arrive during boot, within one bridge round trip of
 * each other; the window only has to outlast that, and must stay short so a
 * deliberate re-tap of the same link later is never swallowed.
 */
export const LAUNCH_TWIN_WINDOW_MS = 10_000;

let lastRouted: { url: string; source: DeepLinkSource; at: number } | null = null;
let routingStarted = false;

/**
 * IPH-05 (audit 2026-12-27): getLaunchUrl() answers the LAST link opened for as long as the app runs, and iOS drops and
 * reloads the page under a running app. Each reload followed that old link again: out of Messages to an item seen an
 * hour ago, or to "Your job is live" for a job paid for earlier. A launch link is followed once per run of the app.
 *
 * sessionStorage lives exactly as long as the running app does (appLock.ts, detectContinuedAppSession). It holds a
 * fingerprint, never the link: a link can carry a one-time token.
 */
const FOLLOWED_KEY = "lh_followed_link";

function fingerprint(url: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < url.length; i++) {
    a = Math.imul(a ^ url.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ url.charCodeAt(i), 1597334677);
  }
  return `${url.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

function alreadyFollowed(url: string): boolean {
  try {
    return sessionStorage.getItem(FOLLOWED_KEY) === fingerprint(url);
  } catch {
    return false; // storage refused: follow it, as before
  }
}

function rememberFollowed(url: string): void {
  try {
    sessionStorage.setItem(FOLLOWED_KEY, fingerprint(url));
  } catch {
    // Storage refused: a reload may follow this link again, as before.
  }
}

/** Test seam: forget the de-duplication state and the started flag, as a new page does. `newRun`: as a new run of the app does. */
export function resetDeepLinkRouterForTests({ newRun = true }: { newRun?: boolean } = {}): void {
  lastRouted = null;
  routingStarted = false;
  if (newRun) sessionStorage.removeItem(FOLLOWED_KEY);
}

/**
 * True when this delivery is the other half of one already routed: the same
 * URL, from the other source, inside the window. Consumes the pairing so a
 * third copy is treated as a fresh delivery.
 */
function isLaunchTwin(url: string, source: DeepLinkSource, now: number): boolean {
  if (!lastRouted) return false;
  const twin =
    lastRouted.url === url &&
    lastRouted.source !== source &&
    now - lastRouted.at < LAUNCH_TWIN_WINDOW_MS;
  if (twin) lastRouted = null;
  return twin;
}

/**
 * Route one inbound URL. Every native URL, from either source, comes through
 * here — src/test/deepLinkOneRouter.test.ts fails if a second path appears.
 */
async function routeIncomingUrl(
  rawUrl: string,
  source: DeepLinkSource,
  navigate: (to: string) => void,
): Promise<void> {
  try {
    if (!rawUrl) return;
    if (isLaunchTwin(rawUrl, source, Date.now())) return;
    if (source === "launch" && alreadyFollowed(rawUrl)) return;
    lastRouted = { url: rawUrl, source, at: Date.now() };
    rememberFollowed(rawUrl);

    // Parse for analytics (host + raw path) even if we end up ignoring the
    // URL — we still want to know how often foreign-host links reach the
    // bridge.
    let host = "";
    let rawPath = "";
    try {
      const parsed = new URL(rawUrl);
      host = parsed.host;
      rawPath = parsed.pathname;
    } catch {
      // Unparseable: still tracked (with empty host/path) so a malformed link
      // is counted; normalizeDeepLinkUrl below returns null for it.
    }
    track(AhaEvent.AppOpenedFromDeepLink, { host, path: rawPath, source });

    // A `helpr://` URL means Stripe just handed us back from the in-app
    // browser sheet. Close it first — otherwise we route underneath a sheet
    // that is still covering the screen and the user sees nothing change.
    if (rawUrl.startsWith(`${NATIVE_RETURN_SCHEME}:`)) {
      try {
        await Browser.close();
      } catch (err) {
        // Routing is what matters; never let this stop the hand-back. "No
        // active window" is the plugin saying no sheet was open (the link came
        // from Mail or Safari): expected, so not an error to log (IOS-14).
        if ((err as { message?: unknown } | null)?.message !== "No active window to close!") {
          report(err, { tags: { source: "nativeReturn.browserClose" } });
        }
      }
      // close() tells nobody (only Done and a swipe send browserFinished), so the screen that opened the sheet is told
      // here: IPH-01, "Opening secure checkout…" stayed up until the app was force-quit. Before navigate(), so the
      // link's own page is the last word on where the member lands.
      endExternalPage("link");
    }

    const internal = normalizeDeepLinkUrl(rawUrl);
    if (internal) {
      // Mark first so NativeLaunchRouter (which may resolve a moment later in
      // a parallel useEffect) doesn't override the deep link with the default
      // post-auth route.
      claimDeepLinkLaunch();
      navigate(holdLinkSecrets(internal)); // SEQ-01: the page gets the token from memory, never from the address
    }
  } catch (err) {
    report(err, { tags: { source: "appUrlOpen" }, context: { url: bareAddress(rawUrl), via: source } });
  }
}

/**
 * Attach the `appUrlOpen` listener, then read the launch URL — once per
 * process. The listener goes first so the retained cold-start event and the
 * launch read race only each other, which `routeIncomingUrl` collapses.
 *
 * STRICT host check lives in `normalizeDeepLinkUrl`: on TestFlight
 * cold-install Capacitor sometimes fires appUrlOpen with the install-source
 * URL; the allowlist keeps it from yanking a fresh user off the guest feed.
 */
export async function startDeepLinkRouting(navigate: (to: string) => void): Promise<void> {
  if (routingStarted) return;
  routingStarted = true;
  try {
    const { App } = await import("@capacitor/app");

    await App.addListener("appUrlOpen", (event) => {
      // Listener signature is sync; surface any rejection rather than letting
      // it become an unhandled one.
      void routeIncomingUrl(event.url, "appUrlOpen", navigate).catch((err) =>
        report(err, { tags: { source: "appUrlOpen" } }),
      );
    });

    try {
      const launch = await App.getLaunchUrl();
      if (launch?.url) await routeIncomingUrl(launch.url, "launch", navigate);
    } catch (err) {
      report(err, { tags: { source: "getLaunchUrl" } });
    }
  } catch (err) {
    report(err, { tags: { source: "startDeepLinkRouting" } });
  }
}
