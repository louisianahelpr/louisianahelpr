/**
 * PostHog client — first-party product analytics.
 *
 * Initialized once from main.tsx. All `track()` calls in
 * src/lib/analytics.ts fan out here automatically, so feature
 * code never imports posthog-js directly.
 *
 * The project key is publishable (safe in client bundles), same
 * as the Supabase anon key. Host + key fall back to the values
 * shown in the PostHog setup snippet so the integration works
 * even before VITE_POSTHOG_KEY is wired into env vars.
 */
import posthog from "posthog-js";
import { automationReason, isLocalDevOrigin, markTestProfileSession } from "@/lib/automatedBrowser";

import { bareAddress, carriesSecretToken, redactInviteToken } from "./redactInviteToken";
const KEY =
  (import.meta.env.VITE_POSTHOG_KEY as string | undefined) ||
  "phc_yA2vkpkovtyfY3zMTsBsxZpqdF5xh78hjvSaZ8mfuunj";

const HOST =
  (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ||
  "https://us.i.posthog.com";

let initialized = false;
let optedOutForTestProfile = false;

/**
 * Every value of a property bag, nested ones too ($set_once): an address loses its query, any other text loses the
 * tokens in it. sentry.ts has the same few lines on purpose: a file shared by these two late chunks lands on every
 * page's first download (Q178).
 */
export function redactInviteProps<P extends object>(props: P): P {
  return JSON.parse(JSON.stringify(props), (_k, v: unknown) =>
    typeof v !== "string" ? v : /^([a-z][\w+.-]*:\/)?\/\S*$/i.test(v) ? bareAddress(v) : redactInviteToken(v)) as P;
}

/**
 * SEQ-01: posthog-js writes the first address and referrer of a visit, whole, into its cookie and local storage, where
 * sanitize_properties never looks. So it does not start while the address or the referrer is itself a secret (a Secret
 * Santa or Homes invite link, a sign-in coming back from Supabase): it starts with the first event after that.
 */
let waitingForCleanAddress = false;
let identityWhileWaiting: Parameters<typeof identifyUser> | null = null;

function startIfAddressIsClean() {
  if (!waitingForCleanAddress) return;
  waitingForCleanAddress = false;
  initPostHog(); // waits again when the address is still a secret
  if (!initialized || !identityWhileWaiting) return;
  const who = identityWhileWaiting;
  identityWhileWaiting = null;
  identifyUser(...who);
}

export function initPostHog() {
  if (initialized || typeof window === "undefined" || !KEY) return;
  // Q2112: a robot (webdriver, the lh_automation flag) or a
  // dev/preview build on http://localhost never starts PostHog, so its
  // automatic pageviews never reach the owner's funnel either.
  if (automationReason() || isLocalDevOrigin()) return;
  if (carriesSecretToken(window.location.href) || carriesSecretToken(document.referrer)) {
    waitingForCleanAddress = true;
    return;
  }
  try {
    posthog.init(KEY, {
      api_host: HOST,
      person_profiles: "identified_only",
      capture_pageview: true,
      capture_pageleave: true,
      // SEQ-01: no address leaves with its query, its fragment or a token (redactInviteToken.ts).
      disable_capture_url_hashes: true,
      sanitize_properties: (props) => redactInviteProps(props),
      // PostHog 1.396.5 introduced an eval() call inside its exception-capture
      // code path that the production CSP (no `unsafe-eval`) correctly blocks,
      // generating a flood of unhandled-rejection Sentry events (JAVASCRIPT-17).
      // Sentry already captures all exceptions (primary), and error_logs captures
      // them too, so PostHog exception capture is triple-redundant. Disable it to
      // stay within the CSP without weakening the policy.
      capture_exceptions: false,
      // Capacitor wraps the app in a WebView; disable session recording
      // by default to avoid surprising bandwidth on cellular.
      disable_session_recording: true,
      // Skip the surveys + exception-autocapture extension scripts (~37KB
      // of unused JS flagged by Lighthouse). We never use surveys, and
      // exception capture is delegated to Sentry, so the standalone
      // extension is unnecessary.
      disable_surveys: true,
      autocapture: false,
      // SEQ-01: we read no PostHog flags, and the flags request sends the first address and referrer of the visit as
      // they were, past sanitize_properties. Off, so nothing goes out unredacted.
      advanced_disable_flags: true,
      // Prevent PostHog from fetching its optional extension scripts
      // (surveys.js ~33KB, exception-autocapture.js ~5KB, toolbar, etc.)
      // from us-assets.i.posthog.com. We don't use any of them — surveys
      // and toolbar are off, and exception capture is disabled here and
      // handled by Sentry instead.
      disable_external_dependency_loading: true,
      loaded: (ph) => {
        if (import.meta.env.DEV) ph.debug(false);
      },
    });
    initialized = true;
  } catch {
    /* swallow — analytics must never break the app */
  }
}

export function captureEvent(event: string, props: Record<string, unknown> = {}) {
  startIfAddressIsClean();
  if (!initialized) return;
  try {
    posthog.capture(event, props);
  } catch { /* ignore */ }
}

export function captureException(err: unknown, props: Record<string, unknown> = {}) {
  if (!initialized) return;
  try {
    const error = err instanceof Error ? err : new Error(String(err));
    posthog.captureException(error, props);
  } catch { /* ignore */ }
}

/**
 * A test profile (is_seed) signed in: stop capturing for the rest of the page.
 * Called by the boot path's is_seed read (src/lib/replayTestProfile.ts).
 */
export function optOutTestProfile() {
  // Tags this page's first-party analytics rows "seed_user" from now on.
  markTestProfileSession(true);
  if (!initialized) return;
  try {
    // Persisted by posthog-js and NOT cleared by reset(): resetUser() opts
    // back in, or a real person signing in on this browser later stays dark.
    optedOutForTestProfile = true;
    posthog.opt_out_capturing();
  } catch { /* ignore */ }
}

export function identifyUser(userId: string, props: Record<string, unknown> = {}) {
  startIfAddressIsClean();
  if (!initialized) {
    if (waitingForCleanAddress) identityWhileWaiting = [userId, props];
    return;
  }
  try {
    posthog.identify(userId, props);
    // SEQ-07: until 2026-12-28 the address went along with the id. Take it off the profile PostHog already has, once on
    // each device (here, so it loads with PostHog and not with every page).
    const done = `helpr_posthog_email_gone_${userId}`;
    if (!localStorage.getItem(done)) {
      posthog.unsetPersonProperties("email");
      localStorage.setItem(done, "1");
    }
  } catch { /* ignore */ }
}

export function resetUser() {
  markTestProfileSession(false);
  identityWhileWaiting = null;
  if (!initialized) return;
  try {
    posthog.reset();
    if (optedOutForTestProfile) {
      optedOutForTestProfile = false;
      posthog.opt_in_capturing({ captureEventName: false });
    }
  } catch { /* ignore */ }
}

export { posthog };
