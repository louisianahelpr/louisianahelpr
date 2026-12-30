/**
 * Sentry initialization — error tracking + Session Replay (prod only).
 *
 * The DSN is publishable (safe in client bundles). Falls back to the
 * project DSN so the integration works even before VITE_SENTRY_DSN is
 * wired into env vars. Disable by clearing the fallback.
 *
 * IMPORTANT: We use named imports (not `import * as Sentry`) so Rollup
 * can tree-shake the Feedback and Replay-Canvas integrations out of the
 * main bundle. Lighthouse flagged ~57KB of unused JS from those modules
 * even with `defaultIntegrations: false` because a namespace import
 * keeps every re-export reachable.
 *
 * Session Replay is enabled ONLY in production builds (gated on
 * `import.meta.env.PROD`), never in an automated browser (Q275,
 * `isAutomatedBrowser`) or a prod build served locally (Q386,
 * `isLocalBuildHost`), with conservative sampling (10% sessions,
 * 100% on-error). All text inputs are masked by default for Stripe PCI
 * safety; media is unmasked so the UI surface is still legible in the
 * replay. Dev builds skip Replay entirely to keep the local bundle and
 * test surface small — errors still report in dev as before.
 *
 * COLD-START PERF: Replay registration is deferred via a dynamic
 * `import("@sentry/react")` inside a `requestIdleCallback` AFTER
 * `init()` returns, so the replayIntegration() call and the DOM
 * recording it triggers don't run on the critical-path bundle eval.
 * (@sentry-internal/replay was the former code-split target but was
 * removed in @sentry/react ≥10.58; replay is now part of the main
 * bundle, but the lazy initialization is preserved.) Sampling rates
 * are set on the initial `init()` config so semantics don't change —
 * the integration just starts capturing a tick later. A 5s `timeout`
 * fallback guarantees registration even if the browser never goes idle.
 *
 * We also skip `browserTracingIntegration`: it's the single heaviest
 * Sentry integration (~25KB gzip) and we don't consume the data — there
 * are zero custom `startSpan` / `startTransaction` calls in the app, so
 * the only thing it produced was automatic page-load + route-change
 * transactions that nobody looks at. Errors (the long-term archive) keep
 * working via the remaining integrations.
 */
import {
  init,
  setUser,
  setTag,
  addBreadcrumb,
  addEventProcessor,
  addIntegration,
  getReplay,
  captureException as sentryCaptureException,
  breadcrumbsIntegration,
  globalHandlersIntegration,
  linkedErrorsIntegration,
  dedupeIntegration,
  httpContextIntegration,
} from "@sentry/react";
import { resolveSentryRelease } from "./sentryRelease";
import { isAutomatedBrowser, isKnownCrawler } from "./automatedBrowser";
import { attachColdLaunchSink } from "./coldLaunchPhases";
import { bareAddress, carriesSecretToken, redactInviteToken, SECRET_ADDRESS_EVENT } from "./redactInviteToken";
import { loadModule } from "@/lib/loadModule";
import { isEnvironmentNoiseMessage } from "@/lib/clientNoise";

// Loaded alone, then called: work chained straight onto import() runs inside Vite's preload wrapper, where a
// failure reads as a broken chunk (dynamicImportThenDoesNoWork).
const sentryReact = () => loadModule(() => import("@sentry/react"));

/**
 * Audit #2 from the 2026-05-27 cold-launch regression triage: a tag that
 * lets us write a Sentry alert rule for "any error during the cold-launch
 * window on a fresh install." The window is the first 10s post-boot —
 * long enough to cover the auth-ready resolution + first protected-route
 * render, short enough to filter out steady-state errors that drown out
 * the cold-launch signal we actually want to alert on.
 *
 * See `docs/sentry-cold-launch-alert.md` for the dashboard-side recipe.
 */
const COLD_LAUNCH_WINDOW_MS = 10_000;

const DSN =
  (import.meta.env.VITE_SENTRY_DSN as string | undefined) ||
  "https://d3221775aacee16ad5837d44f0cbaa33@o4511265714601984.ingest.us.sentry.io/4511270677250048";

/** The DSN this build reports to (src/test/sentryInitPathReachesIngest.test.ts checks it and the CSP). */
export const SENTRY_DSN = DSN;

const ENV =
  (import.meta.env.VITE_SENTRY_ENV as string | undefined) ||
  (import.meta.env.DEV ? "development" : "production");

/**
 * Release tag — see src/lib/sentryRelease.ts for the full rationale.
 *
 * Preferred source is `VITE_SENTRY_RELEASE` (set only inside
 * sentry-release.yml's own build), then `__APP_COMMIT_FULL__` from
 * vite.config.ts, which is the commit SHA in BOTH shipping builds by a
 * different road each: Vercel's web build reads `VERCEL_GIT_COMMIT_SHA`, and
 * the iOS build (`npm run build:ios`, fastlane) reads `git rev-parse HEAD`.
 *
 * CORRECTED 2026-09-02 (lh-observability OBS-005) and again 2026-09-14: the
 * old chain ended in a hardcoded "1.0.0", so a build that could not identify
 * itself reported a release that LOOKED legitimate in the Sentry UI while
 * having no source maps — no production stack trace could symbolicate, for
 * months, with CI green. The tail is now `unidentified-build`, which is
 * unmistakable. src/test/sentryRelease.test.ts holds the whole chain.
 */
const RELEASE = resolveSentryRelease({
  viteRelease: import.meta.env.VITE_SENTRY_RELEASE as string | undefined,
  buildCommit: typeof __APP_COMMIT_FULL__ !== "undefined" ? __APP_COMMIT_FULL__ : undefined,
});

/** Every value of a bag, nested ones too, as posthog.ts does it (and why it is written twice). */
export function redactInviteProps<P extends object>(props: P): P {
  return JSON.parse(JSON.stringify(props), (_k, v: unknown) =>
    typeof v !== "string" ? v : /^([a-z][\w+.-]*:\/)?\/\S*$/i.test(v) ? bareAddress(v) : redactInviteToken(v)) as P;
}

let initialized = false;

/**
 * Patterns matched against `event.message` and the first exception's
 * `value`. Anything that matches is dropped as benign noise so the
 * Sentry issue stream surfaces real bugs faster.
 *
 * Each entry below covers a specific class of non-actionable error —
 * see the comment on each pattern for the rationale.
 */
const BENIGN_MESSAGE_PATTERNS: RegExp[] = [
  // Network blips — connection dropped mid-fetch, user went offline, etc.
  // Not actionable: there's no bug, the request just didn't complete.
  /Load failed/i,
  /NetworkError when attempting to fetch resource/i,
  /Failed to fetch/i,
  /Network request failed/i,
  // functions-js's wrapper for the SAME dropped fetch (FunctionsFetchError):
  // its message is its own, so the patterns above never matched it (Q1615,
  // Sentry JAVASCRIPT-2M: the request never reached the edge, and its retry
  // 5 s later answered 200). A server-side edge failure arrives as a status
  // (FunctionsHttpError) and still reports. src/lib/networkFailure.ts lists
  // the same wording as a transport failure.
  /Failed to send a request to the Edge Function/i,
  // User-initiated aborts (navigation, AbortController). Expected flow.
  /AbortError/i,
  /The (?:user )?aborted a request/i,
  /The operation was aborted/i,
  // Private/Incognito mode storage refusals — legitimate browser policy,
  // not a bug we can fix from JS.
  /QuotaExceededError/i,
  /The operation is insecure/i,
  /IDBDatabase|IndexedDB.*(?:not allowed|denied|disabled)/i,
  // Known harmless ResizeObserver warning — already in ignoreErrors but
  // some browsers surface it with slightly different wording.
  /ResizeObserver loop/i,
  // Capacitor plugin "not available on this platform" — happens whenever
  // a web build tries a native bridge (e.g. Haptics in a desktop browser).
  // The caller already has a graceful fallback; the throw isn't a bug.
  /not (?:available|implemented) on this platform/i,
  /not implemented on web/i,
  // Auth check on a logged-out user — expected control flow when the
  // app calls `getUser()` before knowing whether there's a session.
  /AuthSessionMissingError/i,
  /Auth session missing/i,
  // Stripe SDK occasionally surfaces these as "errors" on intentional
  // flow exits (user cancelled the payment sheet, payment succeeded
  // through a different code path, etc.).
  /Stripe.*(?:cancelled|canceled|succeeded)/i,
];

const EXTENSION_URL_PATTERNS: RegExp[] = [
  /chrome-extension:\/\//i,
  /moz-extension:\/\//i,
  /safari-extension:\/\//i,
  /safari-web-extension:\/\//i,
];

/**
 * The schemes our own code is ever served from: the web (https, http for a
 * local build) and the native shells (iOS capacitor://localhost, Android
 * https://localhost; capacitor.config.ts sets neither scheme, so both are the
 * defaults). A stack whose EVERY url-bearing frame is on some other scheme ran
 * no line of ours: it is a script a host app injected into the page. Q1604/
 * Q1634: Facebook's Android in-app browser threw "Error invoking postMessage:
 * Java object is gone" from iabjs://navigation_performance_logger_android, all
 * three frames, on our home page (Sentry JAVASCRIPT-3B, 2026-10-09).
 */
const SHIPPED_SCRIPT_SCHEME = /^(?:https?|capacitor):\/\//i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

interface MinimalStackFrame {
  filename?: string;
  abs_path?: string;
}

interface MinimalException {
  value?: string;
  stacktrace?: { frames?: MinimalStackFrame[] };
}

interface MinimalEvent {
  message?: string;
  exception?: { values?: MinimalException[] };
}

function isBenignEvent(event: MinimalEvent | null | undefined): boolean {
  if (!event) return false;

  const firstException = event.exception?.values?.[0];
  const candidates: string[] = [];
  if (typeof event.message === "string") candidates.push(event.message);
  if (typeof firstException?.value === "string") candidates.push(firstException.value);

  for (const text of candidates) {
    // A crawler's, host app's or browser's own error (src/lib/clientNoise.ts).
    if (isEnvironmentNoiseMessage(text)) return true;
    for (const pattern of BENIGN_MESSAGE_PATTERNS) {
      if (pattern.test(text)) return true;
    }
  }

  // Browser-extension stack frames — not our code, not actionable.
  const frames = firstException?.stacktrace?.frames ?? [];
  const frameUrls = frames
    .map((f) => f.filename ?? f.abs_path ?? "")
    .filter((u) => ANY_SCHEME.test(u));
  if (frameUrls.length > 0 && frameUrls.every((u) => !SHIPPED_SCRIPT_SCHEME.test(u))) return true;
  for (const frame of frames) {
    const url = frame.filename ?? frame.abs_path ?? "";
    if (!url) continue;
    for (const pattern of EXTENSION_URL_PATTERNS) {
      if (pattern.test(url)) return true;
    }
  }

  return false;
}

/**
 * True for a prod build served on this machine over plain http (vite preview,
 * the CI press sweep on 127.0.0.1). The native apps also load from host
 * "localhost" (iOS capacitor://localhost, Android https://localhost), so the
 * old `hostname === "localhost"` check dropped every native event while letting
 * 127.0.0.1 sweep traffic into the production project (OPEN Q296).
 */
export function isLocalBuildHost(loc: { protocol: string; hostname: string }): boolean {
  if (loc.protocol !== "http:") return false;
  return loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "[::1]";
}

export function initSentry() {
  if (initialized || typeof window === "undefined" || !DSN) return;
  try {
    // A crawler's renderer is tagged automated too (Q2856, automatedBrowser.ts isKnownCrawler): the ledger sync skips
    // a Sentry issue whose every event is automated.
    const automated = isAutomatedBrowser() || isKnownCrawler();
    // Q386: a prod build served on this machine (vite preview, Lighthouse CI
    // and the press sweeps on http://127.0.0.1:4173) records no replay either.
    // beforeSend already drops its errors, but session sampling sent 10% of
    // those page loads' replays straight to the quota. Native is unaffected:
    // capacitor://localhost and https://localhost are not a local build host.
    const localBuild = isLocalBuildHost(window.location);
    const recordReplays = import.meta.env.PROD && !automated && !localBuild;
    // Initial integration set is the minimal "always-on" tracking surface.
    // Session Replay is registered *after* init() returns, on the next
    // idle tick — see the deferred block below. Keeping it out of this
    // array is the whole point of the cold-start perf fix: the Replay
    // module graph is heavy (~38KB parse) and we don't want it walked
    // on the main bundle-eval path.
    const integrations = [
      breadcrumbsIntegration(),
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
      httpContextIntegration(),
    ];

    init({
      dsn: DSN,
      environment: ENV,
      release: RELEASE,
      // Replace defaults with a minimal set. Skips Feedback (~15KB),
      // Replay-Canvas (~4KB), and BrowserTracing (~25KB) integrations
      // that ship with @sentry/react by default. Replay is registered
      // separately (prod only, deferred) with conservative sampling.
      defaultIntegrations: false,
      integrations,
      // No tracing — we removed browserTracingIntegration above.
      // tracesSampleRate left out so Sentry doesn't even register the
      // tracing transport.

      // Session Replay sampling — conservative to keep quota predictable.
      // Set on the initial config (NOT on the deferred addIntegration)
      // so the sampling decision is in place by the time Replay starts.
      //   - 10% random session sample (gives us a visual archive of
      //     "normal" sessions for context, without ingesting everything).
      //   - 25% of sessions that hit an error (Q2501, owner via the lead 2026-11-04;
      //     at 100% Sentry took 127 replays, measured 2026-11-03, against the 50/month plan, all
      //     error replays; a quarter is about 32/month).
      // Both default to 0 in dev because Replay isn't registered there.
      // Both are 0 in an automated browser (Q275, isAutomatedBrowser) and in
      // a prod build served locally (Q386, isLocalBuildHost).
      // Session sampling is 0 (Q746): the plan holds 50 replays/month, and a
      // 10% sample of every session spent them on bot and anonymous visits
      // (408 sent in the 7 days to 2026-09-25, all dropped), so a replay of a
      // session that actually hit an error was refused too.
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: recordReplays ? 0.25 : 0,

      // Don't ship benign noise.
      ignoreErrors: [
        "ResizeObserver loop limit exceeded",
        "ResizeObserver loop completed with undelivered notifications",
        "Non-Error promise rejection captured",
      ],
      beforeSend(event) {
        // Drop events from a prod build served locally (vite preview, the CI
        // press/sweeps on 127.0.0.1), never from the native app.
        if (!import.meta.env.DEV && isLocalBuildHost(window.location)) {
          return null;
        }
        if (isBenignEvent(event)) return null;
        // SEQ-01: no address leaves with its query, its fragment or a token (redactInviteToken.ts).
        if (event.request) {
          if (event.request.url) event.request.url = bareAddress(event.request.url);
          delete event.request.query_string;
          if (event.request.headers) event.request.headers = redactInviteProps(event.request.headers);
        }
        if (event.transaction) event.transaction = bareAddress(event.transaction);
        if (event.extra) event.extra = redactInviteProps(event.extra);
        if (event.message) event.message = redactInviteToken(event.message);
        for (const ex of event.exception?.values ?? []) if (ex.value) ex.value = redactInviteToken(ex.value);
        return event;
      },
      beforeBreadcrumb(crumb) {
        if (crumb.data) {
          for (const k of ["from", "to", "url"]) {
            if (typeof crumb.data[k] === "string") crumb.data[k] = bareAddress(crumb.data[k]);
          }
        }
        if (crumb.message) crumb.message = redactInviteToken(crumb.message);
        return crumb;
      },
    });
    initialized = true;
    window.addEventListener(SECRET_ADDRESS_EVENT, stopReplay);
    // SEQ-01: a replay's own record lists every address it saw, and beforeSend never sees that record.
    try {
      addEventProcessor((event) => {
        const seen = event as { urls?: unknown };
        if (Array.isArray(seen.urls)) seen.urls = seen.urls.map((u) => (typeof u === "string" ? bareAddress(u) : u));
        if (event.request?.url) event.request.url = bareAddress(event.request.url);
        return event;
      });
    } catch { /* ignore */ }
    try { setTag("automated", automated ? "true" : "false"); } catch { /* ignore */ }
    markColdLaunchStart();
    // Phases recorded before Sentry loaded (Q178: nothing imports this SDK
    // early just to drop a breadcrumb any more) land now, at their real time.
    attachColdLaunchSink(markColdLaunchPhase);

    // Defer Replay registration off the critical path. Privacy defaults:
    // - maskAllText: true — every text node (incl. <input> values) is
    //   redacted. Critical for Stripe PCI scope (card numbers, CVCs)
    //   and Supabase magic-link tokens that may appear inline.
    // - blockAllMedia: false, but `block: REPLAY_BLOCKED_MEDIA` — every
    //   <img>/<video>/<picture> is blocked, because that is where user content
    //   lives (ID documents, credential uploads, job photos, avatars; CS-001).
    //   The app's icons are inline SVG, so the replay stays legible.
    // - networkDetailAllowUrls left at its default (empty) — replay
    //   captures request URLs but NOT bodies/headers, so auth tokens
    //   in Supabase responses or Stripe payloads can't leak.
    if (recordReplays) {
      const registerReplay = () => {
        // Dynamic import from `@sentry/react` so the replay integration is
        // registered lazily (on idle/fallback timer) rather than on the
        // critical-path bundle eval. Replay initialization is still deferred;
        // the replay module is bundled with the main chunk because @sentry/react
        // is already a static dependency, but the replayIntegration() call and
        // the DOM recording it triggers are deferred until the browser is idle.
        // (@sentry-internal/replay was removed in @sentry/react ≥10.58.)
        sentryReact()
          .then((m) => {
            if (!m) return; // a recovery reload is under way
            // A test profile signed in before the idle tick: never start.
            if (replayBlocked) return;
            // A recording holds the page's whole address, so none starts on a page whose address is a secret (SEQ-01).
            if (carriesSecretToken(window.location.href)) return;
            const { replayIntegration } = m;
            try {
              addIntegration(
                replayIntegration({
                  maskAllText: true,
                  blockAllMedia: false,
                  block: REPLAY_BLOCKED_MEDIA,
                  // Page moves and requests noted inside the recording: the same addresses as the breadcrumbs above.
                  beforeAddRecordingEvent: (e) => redactInviteProps(e),
                }),
              );
            } catch {
              /* swallow — Replay failure must never break the app */
            }
          })
          .catch(() => {
            /* swallow — Replay chunk download failure must never break the app */
          });
      };
      // requestIdleCallback isn't on Safari < 16.4 — fall back to a short
      // setTimeout so iOS WebViews still get Replay coverage.
      const ric = (window as unknown as {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout?: number },
        ) => number;
      }).requestIdleCallback;
      if (typeof ric === "function") {
        ric(registerReplay, { timeout: 5000 });
      } else {
        setTimeout(registerReplay, 2000);
      }
    }
  } catch {
    /* swallow — error tracking must never break the app */
  }
}

// Supabase PostgrestError / AuthError / StorageError are plain objects with a
// `message` key, not Error instances. Handed to Sentry as-is, the event is
// titled "Object captured as exception with keys: code, details, hint,
// message" and its exception value never carries the real message, so
// isBenignEvent cannot match BENIGN_MESSAGE_PATTERNS against it (a "Failed to
// fetch" wrapped in a PostgrestError was reported instead of dropped) and a
// real error (RLS 42501, PGRST202) arrives with an opaque title. 7 Sentry
// issues in the 30 days to 2026-09-23 matched "Object captured as exception"
// (Q32, PR #1639). The original object rides along as `cause`.
function normalizeToError(err: unknown): unknown {
  if (err instanceof Error) return err;
  if (err && typeof err === "object") {
    const o = err as Record<string, unknown>;
    let msg: string;
    if (typeof o.message === "string" && o.message) {
      msg = o.message;
    } else {
      try {
        msg = JSON.stringify(err) ?? "captured object";
      } catch {
        msg = "captured object (not serialisable)"; // circular; the object is still attached as cause
      }
    }
    const normalized = new Error(msg);
    (normalized as Error & { cause?: unknown }).cause = err;
    return normalized;
  }
  return err;
}

/**
 * `level` is report()'s severity. Without it every report() reached Sentry as
 * level "error" (measured 2026-10-12: "Session lost on a signed-in screen",
 * reported as a warning, is level:error on Sentry JAVASCRIPT-3H), so the
 * ledger sync, which maps Sentry's level, recorded warnings as errors.
 */
export function captureException(
  err: unknown,
  context?: Record<string, unknown>,
  level?: "fatal" | "error" | "warning" | "info",
) {
  // An error reported before main.tsx's first-interaction gate ran initSentry() used to be dropped here
  // without a trace: every cold-launch error and every error on a page whose analytics bootstrap failed
  // reached error_logs but never Sentry (measured 2026-11-17: no accepted Sentry event after 11-14 23:37 UTC
  // while error_logs kept real client errors). The SDK chunk is already loaded by the time anything calls
  // this (errorLogger imported it), so initializing now costs no download.
  if (!initialized) initSentry();
  if (!initialized) return;
  try {
    const hint = { ...(context ? { extra: context } : {}), ...(level ? { level } : {}) };
    sentryCaptureException(normalizeToError(err), Object.keys(hint).length ? hint : undefined);
  } catch { /* ignore */ }
}

/**
 * Mark the start of the cold-launch window so errors that occur within
 * the next ~10s are tagged `cold_launch:true` in Sentry. The Sentry
 * dashboard has an alert rule that fires when ≥1 of these arrive in a
 * 1-hour window — fastest signal we have for "fresh install is broken
 * for real users right now."
 *
 * Idempotent: calling twice during the same window is a no-op for the
 * second call (the timeout from the first will already clear the tag).
 *
 * See `docs/sentry-cold-launch-alert.md` for the dashboard-side recipe.
 */
let coldLaunchTimerStarted = false;
function markColdLaunchStart() {
  if (!initialized || coldLaunchTimerStarted) return;
  coldLaunchTimerStarted = true;
  try {
    setTag("cold_launch", "true");
    setTimeout(() => {
      try { setTag("cold_launch", "false"); } catch { /* ignore */ }
    }, COLD_LAUNCH_WINDOW_MS);
  } catch { /* ignore */ }
}

/**
 * Drop a Sentry breadcrumb for a key cold-launch phase. Visible on any
 * error that fires during/after the phase — invaluable for diagnosing
 * which step of the boot sequence broke.
 *
 * Call sites should match the actual cold-launch sequence:
 *   - "init"                — `initSentry()` ran
 *   - "auth-ready-resolved" — `useAuthReady` saw its first event
 *   - "first-route-rendered"— `<App>` rendered its first non-Suspense child
 *   - "native-redirect-decided" — `NativeRedirect` picked /home or /browse
 */
/** Replay never records user-supplied media (CS-001). */
export const REPLAY_BLOCKED_MEDIA = ["img", "video", "picture"];

export function markColdLaunchPhase(phase: string, timestampSeconds: number = Date.now() / 1000) {
  if (!initialized) return;
  try {
    addBreadcrumb({
      category: "cold-launch",
      message: phase,
      level: "info",
      timestamp: timestampSeconds,
    });
  } catch { /* ignore */ }
}

// Q379: set once the signed-in profile is a test profile (is_seed). The seed
// and e2e accounts spent the 50/month replay quota (2026-09-13: every accepted
// replay but the owner's was a helpr-e2e-* or helpr-seed-* account), and
// Playwright attached over CDP to a normally launched Chrome reports
// navigator.webdriver=false, so isAutomatedBrowser() alone cannot stop them.
let replayBlocked = false;

/**
 * Stop Session Replay for the rest of this page's life: the deferred
 * registration is skipped, and a replay already recording is stopped WITHOUT
 * sending its pending segment. Errors keep reporting. Called by the boot path
 * (src/lib/replayTestProfile.ts) when the signed-in profile is_seed.
 */
export function blockReplayForTestProfile() {
  stopReplay();
}

/** The same, for a page whose address is itself a secret (SEQ-01; ReplayOffOnTokenPages in VercelInsights.tsx). */
function stopReplay() {
  replayBlocked = true;
  if (!initialized) return;
  try {
    void getReplay()?.stop({ flush: false }).catch(() => {
      /* swallow — a replay that will not stop must never break the app */
    });
  } catch {
    /* swallow — Replay failure must never break the app */
  }
}

/**
 * SEQ-08 (security audit 12-27): the account's id only, never the email. Sentry has no call that erases one person, so a
 * deleted member's email stayed there until it aged out. The id names nobody once the account is gone.
 */
export function setSentryUser(user: { id: string } | null) {
  if (!initialized) return;
  try {
    if (user) setUser({ id: user.id });
    else setUser(null);
  } catch { /* ignore */ }
}
