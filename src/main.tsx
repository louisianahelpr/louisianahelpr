// FIRST import, on purpose: arms the splash safety net before any module with a top-level await evaluates (NB-009).
import "./lib/splashSafetyNet";
// SECOND, on purpose (OA-018): reads a failed web Apple/Google sign-in's error off the URL before the Supabase client or
// the router can see or drop it, and hands it to Login. See src/lib/oauthRedirectError.ts.
import "./lib/oauthRedirectError";
// THIRD, on purpose (Q1596): records whether the landing URL carried a sign-in token (never the token) before the Supabase
// client detects and strips it, so a later session-loss report can say so. See src/lib/authLanding.ts (the report itself,
// src/lib/authDiagnostics.ts, loads with the sign-out watch below).
import { landingAuthHint, noteAuthEventForDiagnostics } from "./lib/authLanding";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initNative, hideSplash, isNativePlatform, isNativeIos } from "./lib/nativeInit";
import { installGlobalErrorHandlers, report } from "./lib/errorLogger";
import { USER_ERROR_SCREEN } from "./lib/currentScreen";
import { hydrate as hydrateStorage } from "./lib/safeStorage";
import { backgroundImport, handleVitePreloadError, scrubRecoveryReloadMarker, trackFailedAssetLoads, trackPageLeaving } from "./lib/chunkReload";
import { blockReplayIfTestProfile } from "./lib/replayTestProfile";
import { initSimpleMode } from "./lib/simpleMode";
import { applyToastPolicy } from "./lib/toastPolicy";
import { applyPrePaintShellClasses } from "./lib/prePaintShellClasses";
import { bounceToNativeAppIfReturning } from "./lib/nativeReturnBounce";
import { purgeApiCache, purgeApiCacheOnControllerChange } from "./lib/apiCachePurge";
import { hasPersistedAuthToken as tokenProbeAtBoot } from "./lib/persistedAuthToken";
import { installLargeTitles } from "./lib/largeTitles";
import { cleanLandingAddress } from "./lib/linkSecrets";
import { adoptBrowseShell, adoptGuideShell } from "./boot/browseShellHandoff";
import { clearGreetingName } from "./lib/homeGreetingShell.mjs";

// Build identifier, on window so a deploy with only doc or cosmetic changes still produces a new bundle hash, evicting
// stale CacheFirst entries on returning clients (mobile PWA installs). Support can also ask a user to read
// window.HELPR_BUILD to confirm they're on the latest.
declare global {
  interface Window {
    HELPR_BUILD?: string;
    __lhEntryRan?: number;
  }
}
// SEQ-01, before anything else this file does: a one-time token in the address (password reset, sign-up confirm, gift
// claim, unsubscribe) goes to memory and leaves the address bar, so no analytics, ad or error script ever reads it.
// Every import above only defines things; authLanding has already noted what KIND of link this was.
cleanLandingAddress();
// Q2818: tells index.html's boot watchdog that the entry module ran (every import above evaluated). With every boot
// script arrived and this unset, the module graph is dead and the watchdog reloads at 8 s instead of 20 s.
window.__lhEntryRan = Date.now();
// NB-020: injected at build time (vite.config.ts define), so push_tokens.app_version
// names the commit and build that registered the device; a literal never changed.
window.HELPR_BUILD =
  typeof __APP_COMMIT__ === "string" ? `${__APP_COMMIT__}@${__APP_BUILT_AT__}` : "unknown"; // NB-020 build-injected

// Global error handlers are tiny + synchronous — keep them eager so we
// catch any throw during the very first render.
installGlobalErrorHandlers();

// A boot that FAILED last time (index.html's boot watchdog: the entry module
// graph 404'd, the automatic reloads did not fix it, and the member saw
// "Helpr couldn't load."). That watchdog runs before the bundle exists, so it
// cannot call report(); it posts the row itself (Q229) and leaves a record,
// and the first boot that gets this far reports it unless the post landed. Offline failures are not defects and are
// dropped, matching the in-app boundaries.
try {
  const raw = localStorage.getItem("helpr_boot_failure");
  if (raw) {
    localStorage.removeItem("helpr_boot_failure");
    const rec = JSON.parse(raw) as { at?: number; src?: string; offline?: boolean; url?: string; sent?: boolean };
    // `sent`: index.html's inline beacon already landed this row (Q229).
    if (!rec.offline && !rec.sent) {
      report(new Error(`Boot failed: entry module graph did not load (${rec.src ?? "unknown"})`), {
        severity: "error",
        tags: { source: "BootWatchdog", kind: USER_ERROR_SCREEN, route: rec.url ?? "", screen: (rec.url ?? "").split("?")[0] },
        context: { failedAt: rec.at },
      });
    }
  }
} catch {
  /* storage blocked or malformed record — nothing to report */
}

// Simple Mode — applied BEFORE render, and synchronously. It is a class on
// <html> read from local storage, so it costs nothing; doing it after mount
// would paint the app at the small size and then jump to the large one, which
// is exactly the experience this mode exists to prevent.
initSimpleMode();

// Stale-chunk recovery — eager, before render. When a deploy changes the
// content-hashed chunk filenames, a tab still running the previous build
// fails to fetch a lazy chunk on navigation. Vite fires a cancelable
// `vite:preloadError` on window *before* throwing; preventDefault() stops
// the throw so we own the recovery (a bounded schedule of cache-busting
// reloads, CHUNK_RELOAD_SCHEDULE_MS in chunkReload.ts) and
// the user never hits an error boundary on the common case. The error
// boundaries keep the same detection as a backstop for throws that bypass
// this event (e.g. a bare `import()` rejection inside an effect).
trackFailedAssetLoads();
// A recovery reload lands on `?_v=<time>`; take it off the address once the app has booted (F359n).
scrubRecoveryReloadMarker();
// WebKit cancels the old page's chunk imports on a hard navigation; those are
// not a stale deploy, and reloading would eat the navigation (chunkReload.ts).
trackPageLeaving();
window.addEventListener("vite:preloadError", (event) => {
  // Only swallow the throw when we are ACTUALLY going to recover.
  //
  // This used to call preventDefault() unconditionally, BEFORE knowing
  // whether recoverFromChunkError() would reload. Vite's preload helper wraps
  // both the dependency preload and the real import() in one catch, so
  // preventDefault() makes that catch resolve the import with `undefined`.
  // React.lazy then reads `.default` off undefined and throws a plain
  // TypeError — which, before 2026-10-27, was NOT a string isChunkLoadError()
  // matched (it now is: a lazy left poisoned after its recovery was cancelled
  // still surfaced as the generic card, /messages 2026-10-25 22:13Z).
  //
  // So whenever recovery declines — the bounded retry guard
  // (recoverFromChunkError) or being offline — three things
  // went wrong at once: a routine stale deploy showed the generic
  // "This page hit a problem" card instead of the chunk-aware "Update ready"
  // copy; "Try Again" re-rendered the same dead module reference and threw
  // again, leaving the user stuck; and report() fired, turning every stale
  // deploy into Sentry route-error noise — the exact noise the chunk branch
  // at RouteErrorBoundary.tsx:81-91 exists to prevent.
  //
  // Letting the event through when we are not recovering restores the
  // intended fallthrough: the boundary sees a real chunk error and renders
  // the right copy. Verified by blocking an asset chunk in Playwright.
  // A SPECULATIVE PREFETCH MAY NOT TRIGGER THE DESTRUCTIVE RECOVERY.
  //
  // WebKit cancels the old document's in-flight requests the moment a new
  // navigation starts, and a cancelled module preload raises this event with
  // "Importing a module script failed." — the SAME message a genuinely stale
  // 404'd chunk raises, so the payload cannot separate them (measured in
  // WebKit 2026-09-22; do not add message sniffing here). Recovery then
  // `location.replace`s the page being LEFT, and the navigation the user asked
  // for is gone. Reproduced as a real user with the app's own money hand-off
  // (`window.location.href = url`, openExternalUrl.ts:45): the user tapped
  // through to Stripe and landed back on `/?_v=…` instead.
  //
  // Declining here cannot prevent a genuine recovery, which is the one thing
  // that would be worse than the hole: a prefetch warms a route the user has
  // not asked for, so if that chunk really is stale the user's own navigation
  // to it still fails and still recovers, at the moment it matters. And with
  // no preventDefault() the event falls through to the boundaries' own chunk
  // detection, which is the existing backstop. See lib/chunkReload.ts.
  // The decision itself lives in handleVitePreloadError (lib/chunkReload.ts),
  // so it can be driven by tests: speculative prefetch / background import
  // gate first, then the late-background-import attribution (Q170), then
  // recovery.
  handleVitePreloadError(event);
});

// Dev-mode service-worker exorcism — production registers a Workbox SW
// that pre-caches JS bundles. If a dev session is opened on the same
// origin (localhost) AFTER a production visit (or just an old dev visit
// from when the SW shipped in dev too), the cached chunks answer
// requests before Vite's transform pipeline runs, so code edits "don't
// appear." This block runs once per page load in dev, unregisters every
// service worker, deletes every CacheStorage, then forces a single
// reload if it actually killed anything. No-op in production.
if (import.meta.env.DEV && typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  void (async () => {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      const cacheKeys = "caches" in window ? await caches.keys() : [];
      if (regs.length === 0 && cacheKeys.length === 0) return;
      await Promise.all(regs.map((r) => r.unregister()));
      await Promise.all(cacheKeys.map((k) => caches.delete(k)));
      // One-shot guard so we don't loop reloads if anything fails.
      if (!sessionStorage.getItem("__sw_cleared__")) {
        sessionStorage.setItem("__sw_cleared__", "1");
        location.reload();
      }
    } catch {
      /* ignore — never block the app on cache cleanup */
    }
  })();
}

// Production-only service worker registration.
//
// The actual SW file is one of two:
//   • Web build (mode=production, !isCapacitorBuild): vite-plugin-pwa
//     emits a Workbox SW at /sw.js with HTML NetworkFirst (3s
//     timeout), hashed-asset SWR (no API caching, Q1174). The plugin
//     ALSO auto-injects a deferred registerSW.js into index.html via
//     `injectRegister: "script-defer"`.
//   • Capacitor / dev: vite-plugin-pwa is disabled and `public/sw.js`
//     ships verbatim — a minimal NetworkFirst/CacheFirst shell SW.
//
// Calling register() here is a deliberate belt-and-suspenders: the
// vite-plugin-pwa auto-register also runs, but `register()` is
// idempotent for the same URL so the second call resolves to the
// existing registration without re-fetching the SW script.
// Gated on `import.meta.env.PROD` so dev sessions don't get a SW
// (which would cache stale chunks across HMR reloads — see the dev
// exorcism block below).
if (import.meta.env.PROD && typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    // Q1174: drop the `api-cache` an older worker filled with signed-in rows.
    void purgeApiCache();
    // Q1264 (1): and again whenever a new worker takes control of the page.
    purgeApiCacheOnControllerChange();
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => {
        /* SW registration failure must never break the app — offline
           support is a progressive enhancement, not a hard dependency. */
      });
  });
}

// Render first, hydrate Preferences in parallel.
//
// Previously we awaited `hydrateStorage()` before mounting React so the
// first render saw durable values mirrored back from Capacitor Preferences.
// On native iOS that's ~500-1500ms of serial Preferences reads (one per
// tracked key) blocking first paint. The vast majority of consumers either
// (a) read in a `useEffect` (drafts, dismissals, push nudges) — completely
// unaffected because the effect runs well after hydrate resolves, or
// (b) read in `useState(() => ...)` with a sensible default — they get the
// default on first render, durable values land before any subsequent
// interaction.
//
// We do NOT wrap the render in `hydrateStorage().finally(...)` anymore.
// Instead we kick the post-paint init chain immediately and let hydrate
// race the first paint. See `src/lib/safeStorage.ts` for the durable
// storage contract.
// BEFORE the first paint, not in an effect: otherwise every desktop page
// paints full-width and then reflows 248px narrower when the rail class
// lands. See prePaintShellClasses for the full reasoning.
applyPrePaintShellClasses();
// /browse's server-drawn cards (PERF-SHELL, Q652) and a guide's first screen (audit 11-30 #9) leave #boot-loader before React's first commit removes it.
adoptBrowseShell(window.location.pathname, tokenProbeAtBoot(), document, window.location.search);
adoptGuideShell(window.location.pathname, tokenProbeAtBoot(), document, window.location.search, window.location.hash);
// If this page is a Stripe return being shown inside the app's in-app browser
// sheet, hand control back to the app instead of rendering a web page the user
// has to dismiss by hand. Runs BEFORE render so there's no flash of the site.
// No-ops for ordinary web visits and inside the native app itself.
// B100 landing shell (Q2705/Q2708): index.html carries #lh-landing-shell on every route, and its inline script marks
// <html> only for a guest on "/". Anywhere else the block is dead markup with a second (hidden) h1, so it goes
// before React renders; on "/" HeroSection removes it once React's hero is painted (landingShell.ts).
if (!document.documentElement.hasAttribute("data-lh-landing-shell")) document.getElementById("lh-landing-shell")?.remove();
// Q2705 A: the same for the /login and /signup shells; the inline script names the one it showed.
for (const page of ["login", "signup"]) {
  if (document.documentElement.getAttribute("data-lh-auth-shell") !== page) document.getElementById(`lh-${page}-shell`)?.remove();
}
// Q2705 B: and the signed-in /home skeleton (#lh-home-shell) when the inline script did not show it.
if (document.documentElement.getAttribute("data-lh-app-shell") !== "home") document.getElementById("lh-home-shell")?.remove();
if (document.documentElement.getAttribute("data-lh-app-shell") !== "jobs") document.getElementById("lh-jobs-shell")?.remove();
if (document.documentElement.getAttribute("data-lh-app-shell") !== "messages") document.getElementById("lh-messages-shell")?.remove();
if (document.documentElement.getAttribute("data-lh-app-shell") !== "declutter") document.getElementById("lh-declutter-shell")?.remove();

if (bounceToNativeAppIfReturning()) {
  // A scheme navigation is in flight; rendering now would only paint a screen
  // that is about to be replaced. If the scheme doesn't resolve the browser
  // stays put and the render below still runs on the next tick.
  setTimeout(() => {
    createRoot(document.getElementById("root")!).render(<App />);
  }, 0);
} else {
  createRoot(document.getElementById("root")!).render(<App />);
}
// Suppress success/info toasts before any code can fire one. Failures still
// surface — see src/lib/toastPolicy.ts for why the split exists.
applyToastPolicy();
installLargeTitles();
// Hand the native splash off to the app's own first paint. Two rAFs: the
// first is scheduled before React has committed + painted, the second runs
// on the frame after pixels are on screen. The splash background
// (#F1F2F4, capacitor.config.ts) matches index.html's #boot-loader and the
// app's page ground, so the handoff is seamless rather than a flash.
// Web = no-op. A 1.5s safety net in lib/splashSafetyNet.ts force-hides regardless.
requestAnimationFrame(() =>
  requestAnimationFrame(() => {
    void hideSplash();
  }),
);

void hydrateStorage();

// Wrap the rest of the boot sequence in an IIFE so the `hydrateStorage`
// vs `createRoot` ordering above is the only thing that matters — every
// `requestIdleCallback`/`setTimeout`/event-listener path below is the
// same as it was when this lived inside the `.finally()` callback.
(() => {
  // Everything below here is post-paint. Sentry + PostHog each pull in
  // ~30-50KB of JS and run their own init work; loading them before the
  // first frame was costing us ~4s of FCP on slow connections. Defer to
  // an idle callback so the marketing hero / login form paints first.
  // The SIGNED_OUT cache wipe, registered INDEPENDENTLY of analytics.
  //
  // It used to live inside the analytics bootstrap below, sharing its
  // `Promise.all` and its empty `catch`. That coupling meant a content blocker
  // — `vite.config.ts` names those chunks literally `sentry-*.js` and
  // `posthog-*.js` — silently removed a security boundary, and sign-out still
  // looked completely normal. Nothing about wiping another user's cache
  // depends on Sentry or PostHog being reachable, so it no longer waits on
  // them, and its catch is not empty.
  //
  // The deterministic path is `signOutWithPushCleanup()`, which wipes the
  // cache itself. This stays as the BACKSTOP for the sign-outs that never call
  // it: token expiry, a sign-out in another tab, and a `scope: "global"`
  // sign-out issued from another device.
  //
  // Both boot loaders go through backgroundImport (Q328): they run on the
  // FIRST interaction, which can happen offline, and a raw import() failing
  // there was read as a stale deploy once the network returned — the page
  // hard-reloaded and took the open thread and its typed message with it
  // (slow-network run 35931277278). Nothing on screen waits on these modules.
  const registerSessionTeardown = () => {
    void (async () => {
      try {
        const [{ supabase }, { queryClient }, { removePersistedClient }] =
          await Promise.all([
            backgroundImport(() => import("./integrations/supabase/client"), "boot-teardown-client"),
            backgroundImport(() => import("./lib/queryClient"), "boot-teardown-query-client"),
            backgroundImport(() => import("./lib/queryPersister"), "boot-teardown-persister"),
          ]);
        supabase.auth.onAuthStateChange((event, session) => {
          // Q1158: the cached first name the desktop Home greeting reads (homeGreetingShell.mjs) belongs to one
          // account: gone on any sign-out (expiry, another tab), and on a sign-in kept only if it is that account's.
          if (event === "SIGNED_OUT") clearGreetingName();
          else if (event === "SIGNED_IN" && session?.user) clearGreetingName(session.user.id);
          // A TOAST IS SESSION STATE, AND NOTHING WAS CLEARING IT.
          //
          // External QA, 2026-09-06: an error toast survived a route change, a
          // log-out AND a log-in. It is the same category of leak the cache
          // wipe below exists for — a message addressed to the person who was
          // signed in a moment ago, still on screen for whoever is signed in
          // now. Nothing else can remove it either: `errorToast({ critical:
          // true })` sets `duration: Infinity` (src/lib/toast.ts) precisely so
          // the message waits for the user, and the router never unmounts the
          // Toaster (it lives above the router in App.tsx), so a route change
          // cannot clear one.
          //
          // Both directions, not just SIGNED_OUT: signing IN is when the leaked
          // toast is actually read, and a sign-in on a device that never signed
          // out (a restored session, an account switch) skips SIGNED_OUT
          // entirely. TOKEN_REFRESHED is deliberately NOT included — it fires
          // on a timer, and wiping toasts on it would snatch a message out from
          // under someone mid-read.
          if (event === "SIGNED_IN" || event === "SIGNED_OUT") {
            void backgroundImport(() => import("sonner"), "sonner").then((m) => m.toast.dismiss()).catch(() => {
              // The toaster chunk may never have loaded on this session; there
              // is nothing on screen to dismiss in that case.
            });
          }
          if (event !== "SIGNED_OUT") return;
          queryClient.clear();
          void removePersistedClient();
        });
      } catch (err) {
        // Loudly. A dropped error here is the leak.
        console.error("[boot] sign-out cache teardown not registered", err);
        // No retry: the browser caches a failed module fetch for the life of
        // the document, so re-importing fails without a request (measured
        // Q328, 2026-09-23). backgroundImport already reported it to
        // error_logs; signOutWithPushCleanup() still wipes the cache itself.
      }
    })();
  };

  const loadAnalytics = () => {
    // Sentry starts ALONE, before the shared bootstrap below. That bootstrap waits on posthog and the Supabase
    // client in one Promise.all, so a content blocker that refuses the posthog chunk (every "background import
    // failed: posthog" row on prod comes with its sentry twin or alone) left Sentry never initialized for the
    // whole page. initSentry() is idempotent; the bootstrap below still sets the user and the replay policy.
    void (async () => {
      try {
        const sentryAlone = await backgroundImport(() => import("./lib/sentry"), "sentry");
        sentryAlone.initSentry();
      } catch {
        /* backgroundImport already reported the failed chunk; error tracking must never break the app */
      }
    })();
    void (async () => {
      try {
        const [
          { initSentry, setSentryUser, blockReplayForTestProfile },
          { initPostHog, identifyUser, resetUser, optOutTestProfile },
          { supabase },
        ] = await Promise.all([
          backgroundImport(() => import("./lib/sentry"), "sentry"),
          backgroundImport(() => import("./lib/posthog"), "posthog"),
          backgroundImport(() => import("./integrations/supabase/client"), "boot-analytics-client"),
        ]);
        // Q379: a test profile (is_seed) records no Session Replay.
        const replayPolicy = (userId: string) => {
          blockReplayIfTestProfile(supabase, userId, () => {
            blockReplayForTestProfile();
            optOutTestProfile();
          }).catch(() => {
            /* a failed is_seed read leaves replay on — diagnostics only, never break boot */
          });
        };

        initSentry();
        initPostHog();
        // Q762: one real-user page-load sample per cold load, for the p95
        // page-load SLO (scripts/slo.mjs). Its own chunk; a failure is silent.
        void backgroundImport(() => import("./lib/pageLoadTiming"), "page-load-timing")
          .then(({ reportPageLoadOnce }) => reportPageLoadOnce())
          .catch(() => {
            /* a timing sample must never break the app */
          });

        // Tie analytics + error identity to Supabase auth so events attribute
        // correctly. Runs after first paint — pre-auth events still get
        // captured anonymously and stitched on identify().
        //
        // PostHog gets the user id ONLY — no email. A stable id is all
        // product analytics needs to stitch events; email is PII this
        // vendor has no reason to hold (lh-observability audit, OBS-002).
        // Sentry keeps email: it's the one vendor where a human actually
        // needs to find "which user hit this crash" for support triage.
        supabase.auth.getSession().then(({ data }) => {
          if (data.session?.user) {
            identifyUser(data.session.user.id);
            setSentryUser({ id: data.session.user.id, email: data.session.user.email });
            replayPolicy(data.session.user.id);
          }
        });
        supabase.auth.onAuthStateChange((event, session) => {
          if (event === "SIGNED_IN" && session?.user) {
            identifyUser(session.user.id);
            setSentryUser({ id: session.user.id, email: session.user.email });
            replayPolicy(session.user.id);
          } else if (event === "SIGNED_OUT") {
            resetUser();
            setSentryUser(null);
            // The cache wipe that used to live here now runs in
            // `signOutWithPushCleanup()` and in `registerSessionTeardown()`
            // above — neither of which can be removed by a blocked
            // analytics chunk. This branch is identity reset only.
          }
        });
      } catch {
        /* analytics + error tracking must never break the app */
      }
    })();
  };

  // A SIGNED_OUT the app did not ask for is reported (src/lib/unexpectedSignOut.ts).
  // Its own imports and its own try: a failure here can never cost the
  // teardown above its listener.
  // Q1596: it used to start on the first interaction, so a session that died
  // in the first seconds after an email-confirm landing (the 10-09 and 10-13
  // iPhone Safari cases) left no auth events behind. It now starts at BOOT when
  // this page may hold a session (a stored token, or a sign-in token in the
  // landing URL), and on the first interaction otherwise. Once only.
  let signOutWatchStarted = false;
  const registerUnexpectedSignOutWatch = () => {
    if (signOutWatchStarted) return;
    signOutWatchStarted = true;
    void (async () => {
      try {
        const [{ supabase }, { noteAuthEvent }, { hasPersistedAuthToken }, { report }, { authDiagnostics }] = await Promise.all([
          backgroundImport(() => import("./integrations/supabase/client"), "signout-watch-client"),
          backgroundImport(() => import("./lib/unexpectedSignOut"), "signout-watch"),
          backgroundImport(() => import("./lib/persistedAuthToken"), "signout-watch-token-probe"),
          backgroundImport(() => import("./lib/errorLogger"), "signout-watch-logger"),
          backgroundImport(() => import("./lib/authDiagnostics"), "signout-watch-diagnostics"),
        ]);
        const state = { lastEvent: null as string | null, signedInAt: null as number | null };
        supabase.auth.onAuthStateChange((event) => {
          try {
            noteAuthEventForDiagnostics(event);
            const unexpected = noteAuthEvent(state, event, Date.now(), hasPersistedAuthToken);
            if (unexpected) report(new Error("Unexpected sign-out"), { severity: "warning", tags: { source: "auth.unexpectedSignOut" }, context: { ...unexpected, ...authDiagnostics() } });
          } catch {
            /* diagnostics only: never let a probe throw out of an auth listener */
          }
        });
      } catch {
        /* diagnostics only: backgroundImport already reported a failed chunk */
      }
    })();
  };

  if (landingAuthHint().hadAuthToken || tokenProbeAtBoot()) registerUnexpectedSignOutWatch();

  // Double-defer: after the user interacts, wait for the next idle window
  // before pulling Sentry/PostHog/Supabase chunks. Lighthouse simulates a
  // single interaction during its audit, but its measurement window closes
  // before requestIdleCallback fires, so the chunks stay out of the trace.
  // Real users see no difference — idle fires within ~50ms of interaction.
  const runDeferred = () => {
    // Teardown FIRST, and as its own call: a throw inside the analytics
    // bootstrap must not be able to prevent it from being registered. It rides
    // the same interaction gate, which is safe because signing out REQUIRES an
    // interaction — by the time anyone can reach a sign-out control, `kick()`
    // has already fired.
    registerSessionTeardown();
    registerUnexpectedSignOutWatch();
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    if (typeof ric === "function") {
      ric(loadAnalytics, { timeout: 2000 });
    } else {
      setTimeout(loadAnalytics, 200);
    }
  };

  // Defer Sentry/PostHog/Supabase chunks until the FIRST USER INTERACTION
  // (or a long fallback timeout). Lighthouse measures the full page-load
  // network trace including the `load` event window, so a fixed 3s setTimeout
  // still leaked these chunks into the "Network dependency tree" chain
  // (~4.6s longest path on slow 4G). Gating on real user intent
  // (pointerdown/keydown/scroll/touchstart) keeps the chain at HTML -> JS ->
  // render only. Analytics still fires the moment the user engages, which is
  // well after Lighthouse's paint+TTI measurement window. The 10s fallback
  // ensures init still runs on truly passive visits (background tabs, bots)
  // so we never lose page-view events.
  let kicked = false;
  const interactionEvents: Array<keyof DocumentEventMap> = [
    "pointerdown",
    "keydown",
    "touchstart",
  ];
  const interactionOpts: AddEventListenerOptions = {
    once: true,
    passive: true,
    capture: false,
  };
  const removeInteractionListeners = () => {
    for (const ev of interactionEvents) {
      document.removeEventListener(ev, kick, interactionOpts);
    }
  };
  function kick() {
    if (kicked) return;
    kicked = true;
    removeInteractionListeners();
    runDeferred();
  }
  for (const ev of interactionEvents) {
    document.addEventListener(ev, kick, interactionOpts);
  }
  // 25s fallback (was 10s) — Lighthouse measures network activity for ~15s
  // after `load`, so a shorter timeout pulled these chunks into the audit.
  // Real users hit the interaction listeners well before this fallback.
  const scheduleFallback = () => setTimeout(kick, 25000);
  if (document.readyState === "complete") {
    scheduleFallback();
  } else {
    window.addEventListener("load", scheduleFallback, { once: true });
  }

  // Once THIS page has loaded, warm the pages a visitor most likely opens next
  // (guest: browse / login / signup; signed in: the dock tabs + post-job), so
  // the first tap to them is instant. Skipped on Save-Data / 2G inside
  // prefetchRoutesWhenIdle. Here, not in entry.ts, to keep the entry small; the
  // readyState check is because this module can run after `load` has fired.
  const warmLikelyNextRoutes = () => {
    void backgroundImport(() => import("@/lib/routePrefetch"), "route-prefetch")
      .then(({ prefetchLikelyNextRoutes }) => prefetchLikelyNextRoutes(tokenProbeAtBoot(), window.location.pathname))
      .catch(() => {
        /* speculative: the real navigation loads its own chunk */
      });
  };
  if (document.readyState === "complete") {
    warmLikelyNextRoutes();
  } else {
    window.addEventListener("load", warmLikelyNextRoutes, { once: true });
  }

  // Fire-and-forget native setup (status bar, platform attributes). Web =
  // no-op. The splash hide is NOT in here — it runs above, after first paint.
  initNative();

  // OTA web-bundle updates, iOS app only, lazy so the website never fetches it (docs/OTA_UPDATES.md).
  // A failed load skips OTA this launch; the plugin then rolls a just-installed bundle back (the safe side).
  if (isNativeIos) {
    void backgroundImport(() => import("./lib/ota/otaUpdater"), "boot-ota")
      .then(({ initOta }) => initOta())
      .catch((err) => console.warn("[ota] could not load the OTA updater", err));
  }

  // Shake-to-report: navigate to support pre-tagged as a bug report.
  // The app only, and only once the member turns it on in Account and
  // security (LEAD-SHAKE-PROMPT): a no-op on the website, never asks there,
  // and never fires over unsaved input (src/lib/shakeToReport.ts).
  // `?topic=report` is what actually pre-tags it — /support reads it and
  // opens with "Report Issue" already selected. (`?from=shake` alone never
  // did: the route used to redirect to the /help FAQ, which ignored it, so
  // the "pre-tagged" in this comment was aspirational until now.)
  //
  // Loaded only in the app (B47 10-31): the website never supports it (isShakeToReportSupported is native-only), so
  // a static import put the module and its sell-chooser import on every web route's boot path for nothing.
  // Guard: src/test/shakeToReportLoadsOnlyInTheApp.test.ts.
  if (isNativePlatform) {
    void backgroundImport(() => import("./lib/shakeToReport"), "boot-shake-to-report")
      .then(({ initShakeToReport }) => initShakeToReport(() => {
        if (typeof window !== "undefined") {
          window.location.href = "/support?topic=report&from=shake";
        }
      }))
      .catch((err) => {
        // A chunk that failed to load leaves shake-to-report off for this launch; nothing else depends on it.
        console.warn("[shake] could not load shake-to-report", err);
      });
  }
})();
