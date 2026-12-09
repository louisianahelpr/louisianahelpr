import { isRecoveryReloadInFlight, onStaleChunkLoad, setRecoveryReloadInFlight } from "@/lib/loadModule";
import { isConfirmedOffline, onReconnect, settleOfflineHint } from "@/lib/connectivity";

/**
 * Stale-chunk recovery — shared by the error boundaries and the eager
 * `vite:preloadError` handler in `main.tsx`.
 *
 * When a deploy ships new content-hashed chunks, a tab opened against the
 * previous build still references the now-404'd old filenames. The next
 * lazy `import()` throws "Failed to fetch dynamically imported module"
 * (or Vite fires a `vite:preloadError` event before any boundary catches).
 * The only real fix is a hard reload that bypasses the SW/HTTP cache so the
 * browser pulls the fresh chunk manifest. A bounded session counter
 * (CHUNK_RELOAD_SCHEDULE_MS) keeps us from looping if reloading can't recover.
 */

/** True when `err` looks like a stale-chunk / mismatched-React-instance failure. */
export const isChunkLoadError = (err: unknown): boolean => {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /ChunkLoadError/i.test(msg) ||
    /Loading chunk \d+ failed/i.test(msg) ||
    // Stale React module after HMR / deploy: the previous render's React
    // dispatcher was unmounted while a lazy chunk finished loading, so any
    // hook call (useContext, useState, etc.) sees a null dispatcher. A
    // hard reload re-binds every module to the same React instance.
    /dispatcher\.use[A-Z]\w*/i.test(msg) ||
    /Cannot read propert(y|ies) of null \(reading 'use[A-Z]\w*'\)/i.test(msg) ||
    /null is not an object \(evaluating '[\w.]*dispatcher/i.test(msg) ||
    // Invalid hook call — same root cause (mismatched React instances).
    /Invalid hook call/i.test(msg) ||
    // A lazy chunk whose import Vite resolved with `undefined`. main.tsx's
    // vite:preloadError handler calls preventDefault() when it starts a
    // recovery, and Vite's preload helper then resolves the failed import()
    // with undefined; React.lazy caches that and reads `.default` off it on
    // every later render. It is a dead chunk, fixed only by a reload. While the
    // reload is in flight the boundaries already stay quiet; this covers the
    // same poisoned lazy surfacing once the flag is down (a scheduled retry
    // cancelled by navigating, or one that declined at fire time), which on
    // 2026-10-25 22:13Z showed "Something went sideways" on /messages during
    // the 3caabd851f deploy and left "Try Again" re-throwing the dead lazy.
    // WebKit, V8 and Gecko wordings of the same read.
    // WebKit quotes the whole expression, so a bare `(await import(...)).default` reads with parens and backticks in
    // it: Vite's `(await p(()=>import(`./X.js`),__vite__mapDeps([...]))).default` (Sentry JAVASCRIPT-5K, Q2804).
    /undefined is not an object \(evaluating '[^']*\.default'\)/i.test(msg) ||
    /Cannot read propert(y|ies) of undefined \(reading 'default'\)/i.test(msg) ||
    /can't access property "default", [\w$.]+ is undefined/i.test(msg) ||
    /[\w$]+\._result is undefined/i.test(msg) ||
    // React's development build checks `'default' in moduleObject` first.
    /Cannot use 'in' operator to search for 'default' in undefined/i.test(msg)
  );
};

/** Timestamp (ms) of the most recent automatic reload attempt. */
const RELOAD_FLAG = "helpr_chunk_reload_at";
/** Automatic reload attempts spent on the current failure episode. */
const RELOAD_COUNT = "helpr_chunk_reload_count";

/**
 * Hard cap on automatic reloads per failure episode, and the wait before each.
 *
 * Q199 (2026-09-23): a visitor mid-deploy got "Helpr couldn't load." on
 * /support and /legal, and everything loaded a minute later. Reproduced in
 * e2e/happy-path/deploy-stale-chunk.spec.ts: when the page reloaded for a
 * stale chunk lands on the PREVIOUS build's HTML again (the deploy still
 * propagating), its chunks are already gone, and both layers gave up at once:
 * index.html's boot watchdog showed the error screen for any failure within
 * 10s of a reload, and a route chunk waited 30s behind the honest error card.
 * A reload that lands on a consistent build always recovers, so recovery now
 * keeps trying on this schedule, quietly, for about a minute, and only then
 * shows an error: a genuinely broken build still ends on the error screen,
 * after CHUNK_RELOAD_MAX_ATTEMPTS reloads and never more.
 *
 * Index = attempts already spent; the delay is measured from the previous
 * attempt. index.html's boot watchdog carries a copy of this schedule (it runs
 * before the bundle exists); src/lib/chunkReload.test.ts holds them equal.
 */
export const CHUNK_RELOAD_SCHEDULE_MS: readonly number[] = [0, 5_000, 15_000, 40_000];
export const CHUNK_RELOAD_MAX_ATTEMPTS = 4;
/**
 * An attempt older than this belongs to a previous episode (a later deploy),
 * so the counter starts over. Also the minimum age before a successful chunk
 * load may clear the counter: clearing it at once would let "entry loads,
 * route chunk still 404s" reload forever.
 */
export const CHUNK_RELOAD_EPISODE_MS = 5 * 60_000;

/** The browser's raw hint. Only a hint (connectivity.ts): settle it with settleOfflineHint before giving up (FTU-1125). */
const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

const readState = (): { count: number; last: number } => {
  let count = 0;
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_FLAG) || "0") || 0;
    const rawCount = sessionStorage.getItem(RELOAD_COUNT);
    count = Number(rawCount || "0") || 0;
    // A timestamp with no counter (a tab from the previous build, or a test
    // arming the guard the old way) means one attempt is already spent.
    if (last > 0 && rawCount === null) count = Math.max(count, 1);
  } catch {
    /* sessionStorage unavailable (private mode / SSR) — treat as fresh */
  }
  if (last > 0 && Date.now() - last > CHUNK_RELOAD_EPISODE_MS) return { count: 0, last: 0 };
  return { count, last };
};

/**
 * THE reload decision, pure, shared by every recovery path: given the attempts
 * already spent this episode and when the last one was, reload after
 * `delayMs` (0 = now), or give up and show the error. index.html's boot
 * watchdog implements the same function in ES5 (it runs before this module
 * exists); chunkReload.test.ts runs both over the same grid of states.
 */
export type ChunkReloadDecision = { reload: true; delayMs: number } | { reload: false };
export const decideChunkReload = (state: { count: number; last: number }, now: number, offline: boolean): ChunkReloadDecision => {
  // Offline is not a stale deploy: reloading cannot fetch the chunk, and the
  // purge would destroy the offline precache (see hardReloadBypassCache).
  if (offline) return { reload: false };
  let { count, last } = state;
  if (last > 0 && now - last > CHUNK_RELOAD_EPISODE_MS) {
    count = 0;
    last = 0;
  }
  if (count >= CHUNK_RELOAD_MAX_ATTEMPTS) return { reload: false };
  const wait = count === 0 ? 0 : CHUNK_RELOAD_SCHEDULE_MS[count] - (now - last);
  return { reload: true, delayMs: Math.max(0, wait) };
};

/**
 * Persist an attempt. Returns false when the counter did not stick: without
 * storage there is no cap across reloads, so no attempt beyond the first may
 * proceed (fail closed, never loop).
 */
const writeAttempt = (count: number): boolean => {
  try {
    sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
    sessionStorage.setItem(RELOAD_COUNT, String(count));
    return sessionStorage.getItem(RELOAD_COUNT) === String(count);
  } catch {
    // Storage blocked (private mode / WKWebView): caller treats false as "no cap persisted" and fails closed.
    return false;
  }
};

/** The `_v` this page landed with, kept once scrubRecoveryReloadMarker() took it off the address (F359n). */
let scrubbedRecoveryMarker = 0;

/**
 * F359n (audit 11-10): after an offline recovery the address read
 * /declutter/item/<id>?_v=1794341313312, and sharing or copying the page
 * carried the number. Boot calls this once, before the router reads the
 * location is settled: it remembers the marker at once (landedFromRecentRecoveryReload
 * still needs it while storage is blocked) and takes `_v` off the address with
 * replaceState once the app has BOOTED (#boot-loader gone). index.html's boot
 * watchdog reads `_v` from the address for its own fail-closed check and stops
 * once booted, so scrubbing earlier would let a storage-blocked boot loop.
 */
export const scrubRecoveryReloadMarker = (): void => {
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return; // unparseable URL: the address keeps `_v`, which only looks odd
  }
  if (!url.searchParams.has("_v")) return;
  scrubbedRecoveryMarker = Number(url.searchParams.get("_v") || "0") || 0;
  url.searchParams.delete("_v");
  const booted = () => document.readyState !== "loading" && !document.getElementById("boot-loader");
  const scrub = () => {
    try {
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {
      // replaceState refused: the address keeps `_v`.
    }
  };
  if (booted()) {
    scrub();
    return;
  }
  if (scrubTimer) clearInterval(scrubTimer);
  scrubTimer = setInterval(() => {
    if (!booted()) return;
    if (scrubTimer) clearInterval(scrubTimer);
    scrubTimer = null;
    scrub();
  }, SCRUB_POLL_MS);
};
let scrubTimer: ReturnType<typeof setInterval> | null = null;
export const SCRUB_POLL_MS = 250;

/** True when this page is a `_v` recovery reload from within the episode window (the marker scrubbed at boot, or still in the URL). */
const landedFromRecentRecoveryReload = (): boolean => {
  try {
    const v = scrubbedRecoveryMarker || Number(new URL(window.location.href).searchParams.get("_v") || "0") || 0;
    return v > 0 && Date.now() - v <= CHUNK_RELOAD_EPISODE_MS;
  } catch {
    // Unparseable URL: cannot tell whether this page is a recovery reload, so fail closed.
    return true;
  }
};

/** Longest a single purge step (SW unregister, cache delete) may block the reload. */
export const PURGE_STEP_TIMEOUT_MS = 3000;

/** Undo one spent attempt (recovery aborted before any reload happened). */
const refundAttempt = (): void => {
  try {
    const n = Number(sessionStorage.getItem(RELOAD_COUNT) || "0") || 0;
    if (n > 0) sessionStorage.setItem(RELOAD_COUNT, String(n - 1));
  } catch {
    /* no storage: nothing was persisted, nothing to refund */
  }
};

let pendingRetry:ReturnType<typeof setTimeout> | null = null;
/** Cancels a retry that is checking the connection, or that found the device offline and waits for it to come back. */
let pendingOnlineRetry: (() => void) | null = null;

/**
 * FTU-1125: run `online` once the connection is settled. The browser's false onLine is only a hint, so ask the
 * backend first; if it answers, go now. If it is really offline, wait for the `online` event or a confirmed
 * reconnect (connectivity.ts re-asks every 20 s), then settle again. Cancellable through pendingOnlineRetry.
 */
const settleThen = (online: () => void): void => {
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    if (pendingOnlineRetry === cancel) pendingOnlineRetry = null;
  };
  pendingOnlineRetry = cancel;
  void settleOfflineHint().then((offline) => {
    if (cancelled) return;
    pendingOnlineRetry = null;
    if (!offline) {
      online();
      return;
    }
    const back = () => {
      stop();
      settleThen(online);
    };
    const unsubscribe = onReconnect(back);
    window.addEventListener("online", back);
    const stop = () => {
      window.removeEventListener("online", back);
      unsubscribe();
      if (pendingOnlineRetry === stop) pendingOnlineRetry = null;
    };
    pendingOnlineRetry = stop;
  });
};

/**
 * Speculative route prefetches currently in flight (`src/lib/routePrefetch.ts`).
 *
 * THE HOLE THIS CLOSES (reproduced in WebKit as a real user, 2026-09-22):
 * `hardReloadBypassCache` ends with `location.replace(href + "&_v=<now>")` —
 * it reloads whatever page is CURRENT, i.e. the page being LEFT. WebKit
 * cancels the old document's in-flight requests once a new navigation starts,
 * and a cancelled module preload raises `vite:preloadError` with the message
 * "Importing a module script failed." — byte-for-byte what a genuinely stale
 * 404'd chunk raises, so the message cannot tell the two apart (measured; do
 * not try to sniff it). So the user's own navigation cancels a prefetch, the
 * cancellation is read as a stale deploy, and the recovery reload replaces the
 * navigation they asked for with the page they were leaving.
 *
 * Repro (scripts/repro-chunk-nav-eaten.mjs): hover a footer link on `/` so the
 * real `prefetchRoute` fires, serve that chunk slowly (bad LTE), then run the
 * app's own money hand-off — `window.location.href = url`, openExternalUrl.ts:45
 * — to a destination that takes a few seconds, as a cold Stripe redirect does.
 * The user does not reach Stripe; they land back on `/?_v=…`.
 *
 * Why gating on "speculative" is safe, and why nothing weaker would be: a
 * prefetch is fire-and-forget warming for a route the user has NOT asked for.
 * If that chunk is genuinely stale, declining here loses NOTHING — the user's
 * real navigation to that route still fails, and recovers with full force at
 * the moment it actually matters. The recovery is deferred to the point of
 * need, never prevented. And because main.tsx only calls preventDefault() when
 * it is actually recovering, declining leaves the event to fall through to the
 * error boundaries' own chunk detection, which is the existing backstop.
 */
let speculativePrefetchesInFlight = 0;

/**
 * Mark a speculative prefetch as in flight. Returns the settle function; call
 * it in a `finally` so a rejection cannot leak the count upward (a leaked
 * count would suppress recovery forever, which is the one way this gate could
 * become dangerous).
 */
export const beginSpeculativePrefetch = (): (() => void) => {
  speculativePrefetchesInFlight += 1;
  let settled = false;
  return () => {
    if (settled) return;
    settled = true;
    speculativePrefetchesInFlight = Math.max(0, speculativePrefetchesInFlight - 1);
  };
};

/**
 * A BACKGROUND lazy import (analytics, error reporting, identify) that no
 * user action is waiting on. Its failure must never trigger the recovery
 * reload, for the same reason a speculative prefetch must not (see above):
 * declining costs nothing, because nothing on screen needs that module.
 *
 * THE HOLE THIS CLOSES (Q131, measured on prod 2026-09-23). A browser caches
 * a failed module fetch for the life of the document, so a chunk first
 * requested while the device was OFFLINE keeps failing after the network
 * returns. Applying to a job back online: `apply_to_job` answered 200 and the
 * row landed, then onSuccess's `track()` asked for the posthog chunk, which had
 * failed offline; `vite:preloadError` fired, the device was online again, so
 * recovery reloaded the page to `/home?_v=...` and wiped "Application
 * sent!" as it appeared. The user was left with no confirmation for an
 * application that had gone through.
 */
export async function backgroundImport<T>(load: () => Promise<T>, name: string = "unnamed"): Promise<T> {
  const settle = beginSpeculativePrefetch();
  // A load that never settles (a stalled request with no network error) must
  // not hold the gate forever: while it is held, main.tsx declines EVERY
  // stale-chunk recovery, including one for a route the user is waiting on.
  //
  // Releasing the gate does NOT hand this import back to recovery (Q170). A
  // load still pending past the timeout is counted as LATE; while any late
  // load is pending, handleVitePreloadError defers its decision until the
  // failing import's own rejection has had the chance to reach the catch
  // below, which marks the error background-owned. Its failure is ignored;
  // any other failure (an unrelated route chunk) still recovers.
  let late = false;
  const gateTimer = setTimeout(() => {
    late = true;
    lateBackgroundImports += 1;
    settle();
  }, BACKGROUND_IMPORT_GATE_TIMEOUT_MS);
  try {
    return await loadWithOneRetry(load, () => !late);
  } catch (err) {
    // Vite rethrows the very object it put on the vite:preloadError event, so
    // this marks exactly the event this import raised.
    if (err !== null && (typeof err === "object" || typeof err === "function")) backgroundOwnedErrors.add(err);
    // The browser caches a failed module fetch for the life of the document,
    // so every later call for this module fails too, and each caller's catch
    // drops what it was sending. Count it and tell the listener (errorLogger),
    // so the loss itself is visible (Q161).
    backgroundImportFailures[name] = (backgroundImportFailures[name] ?? 0) + 1;
    try {
      backgroundImportFailureListener?.(name, err);
    } catch {
      /* the listener is best-effort; the caller still gets the original error */
    }
    throw err;
  } finally {
    clearTimeout(gateTimer);
    settle();
    if (late) lateBackgroundImports = Math.max(0, lateBackgroundImports - 1);
  }
}

/**
 * prod error_logs 2026-11-14: ~35 "background import failed" rows in 8 days (sentry, posthog, boot-*,
 * signout-watch), each one chunk that failed once. Ask a second time before counting it: a browser that
 * keeps no failed module fetch loads it on the retry, and one that does fails at once, as before. Only a
 * failure inside the gate timeout is retried. The
 * first failure is marked background-owned at once, so its vite:preloadError never reloads the page.
 */
async function loadWithOneRetry<T>(load: () => Promise<T>, mayRetry: () => boolean): Promise<T> {
  try {
    return await load();
  } catch (first) {
    // A load that already ran past the gate timeout is not asked again: a second slow wait would hold the
    // late count (and so defer every recovery decision) for twice as long.
    if (!mayRetry()) throw first;
    if (first !== null && (typeof first === "object" || typeof first === "function")) backgroundOwnedErrors.add(first);
    return await load();
  }
}

/** Background imports whose gate timed out while their load is still pending (Q170). */
let lateBackgroundImports = 0;
/** Errors a background import's load rejected with: never a reason to reload (Q170). */
const backgroundOwnedErrors = new WeakSet<object>();

/** True while a background import is pending past its gate timeout. */
export const isLateBackgroundImportPending = (): boolean => lateBackgroundImports > 0;

/**
 * The `vite:preloadError` listener main.tsx registers.
 *
 * 1. A speculative prefetch or a background import is in flight: decline
 *    (see beginSpeculativePrefetch and backgroundImport above).
 * 2. A background import is pending PAST its gate timeout (Q170): this event
 *    may be that import failing late. Vite dispatches the event and then, as
 *    it was not prevented, rethrows the same error object, which reaches
 *    backgroundImport's catch within a few microtasks. So decide after a
 *    macrotask: a background-owned error is ignored (the Q131 hole: reloading
 *    for it wipes what the user just did); anything else is an unrelated
 *    chunk, and recovers. No preventDefault in this branch, so a route chunk
 *    also still falls through to RouteErrorBoundary's own chunk detection.
 *    A payload that is not an object cannot be attributed, so it is declined
 *    here, and the boundary backstop still recovers a route chunk.
 * 3. Otherwise recover now, and swallow the throw only when actually
 *    recovering (see main.tsx for why).
 */
export const handleVitePreloadError = (event: Event): void => {
  if (isSpeculativePrefetchInFlight()) return;
  if (isLateBackgroundImportPending()) {
    const payload = (event as Event & { payload?: unknown }).payload;
    if (payload === null || (typeof payload !== "object" && typeof payload !== "function")) return;
    setTimeout(() => {
      if (backgroundOwnedErrors.has(payload)) return;
      if (isRecoveryReloadInFlight()) return;
      recoverFromChunkError();
    }, 0);
    return;
  }
  if (recoverFromChunkError()) event.preventDefault();
};

/**
 * How long a background import may hold the recovery gate. Measured on prod
 * 2026-09-23 (Q161): the lazy chunks backgroundImport loads (supabase-client,
 * posthog, sentry) arrive in well under a second on a normal connection; 15s
 * covers a slow cellular fetch many times over, and anything still pending
 * after that is stalled, not loading.
 */
export const BACKGROUND_IMPORT_GATE_TIMEOUT_MS = 15_000;

/** Failed background imports this document, by module name (Q161). */
const backgroundImportFailures: Record<string, number> = {};
let backgroundImportFailureListener: ((name: string, err: unknown) => void) | null = null;

/** Register the one listener told about each failed background import (errorLogger). */
export const onBackgroundImportFailure = (fn: ((name: string, err: unknown) => void) | null): void => {
  backgroundImportFailureListener = fn;
};

/** Snapshot of the failed-background-import counter. */
export const getBackgroundImportFailures = (): Record<string, number> => ({ ...backgroundImportFailures });

/**
 * True from the moment the page starts to be LEFT (beforeunload / pagehide)
 * until it is plainly still alive (pageshow, or LEAVING_CLEAR_MS later).
 *
 * THE HOLE THIS CLOSES (Journeys J8 on WebKit, run 41685221879, 2026-11-03):
 * the speculative-prefetch gate above covers only prefetches, but WebKit
 * cancels EVERY in-flight dynamic import of the old document when a hard
 * navigation starts. J8 went to /login, then to /home, and about 12 ordinary
 * lazy imports of /login (signed-in chrome, notification feed, MobileNav...)
 * were cancelled with the stale-chunk message; recovery then
 * `location.replace`d /login?_v=..., eating the navigation. Any hard
 * navigation while late chunks load can hit it on Safari/WKWebView: a typed
 * URL, or the Stripe hand-off in openExternalUrl.ts.
 *
 * While leaving, recovery is a no-op: no reload and no attempt spent. Nothing
 * is lost: a chunk that is genuinely stale is requested again by the NEW page,
 * which recovers there. If the unload never happens (cancelled, blocked, or a
 * bfcache restore), the flag clears and recovery works as before.
 */
let pageLeaving = false;
let pageLeavingTimer: ReturnType<typeof setTimeout> | null = null;
/** How long "leaving" lasts if the page is still alive (a cancelled or blocked unload). */
export const LEAVING_CLEAR_MS = 3000;

const clearPageLeaving = (): void => {
  pageLeaving = false;
  if (pageLeavingTimer) clearTimeout(pageLeavingTimer);
  pageLeavingTimer = null;
};

const markPageLeaving = (): void => {
  pageLeaving = true;
  if (pageLeavingTimer) clearTimeout(pageLeavingTimer);
  pageLeavingTimer = setTimeout(clearPageLeaving, LEAVING_CLEAR_MS);
};

/** True while the page is being left (see pageLeaving above). */
export const isPageLeaving = (): boolean => pageLeaving;

/** Registered once by main.tsx: tracks whether the page is being left. */
export const trackPageLeaving = (): void => {
  window.addEventListener("beforeunload", markPageLeaving);
  window.addEventListener("pagehide", markPageLeaving);
  window.addEventListener("pageshow", clearPageLeaving);
};

/** True while at least one speculative route prefetch is still in flight. */
export const isSpeculativePrefetchInFlight = (): boolean => speculativePrefetchesInFlight > 0;

/**
 * True from the moment a recovery reload has STARTED until the page goes away.
 *
 * The reload is not instant (SW unregister and cache purge come first), and in
 * that window the failed import keeps producing errors. The one that matters:
 * main.tsx's `vite:preloadError` handler calls preventDefault() when it starts
 * a recovery, which makes Vite resolve the import with `undefined`, so
 * React.lazy throws a plain TypeError ("undefined is not an object (evaluating
 * 'e._result.default')"). That is not a chunk error by message, so
 * RouteErrorBoundary rendered "This page hit a problem." — and reported it —
 * a few frames before the page reloaded. Measured on the preview build in
 * WebKit, /browse: card at +15ms, pagehide at +37ms, on every run. Boundaries
 * read this flag to show their quiet reloading state instead.
 */
// The flag itself lives in loadModule.ts, which every lazy-module site reads (B68, 11-01).
export { isRecoveryReloadInFlight };

/**
 * Drop the recovery reload's `_v` cache-buster from the address once a chunk has loaded (audit 1110 F359n: after an
 * offline recovery the item page read /declutter/item/<id>?_v=1794341313312, and Share or Copy link carried the odd
 * number). Only when sessionStorage works: without it `_v` is the one marker that stops attempt 1 from repeating on
 * every reloaded page (recoverFromChunkError), so a storage-blocked visitor keeps the odd address rather than a loop.
 * Other params and the hash stay; a refused replaceState leaves the address as it was.
 */
const stripRecoveryCacheBuster = (): void => {
  try {
    if (typeof window === "undefined" || typeof history === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("_v")) return;
    const probe = "helpr_chunk_reload_probe";
    sessionStorage.setItem(probe, "1");
    sessionStorage.removeItem(probe);
    url.searchParams.delete("_v");
    history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Blocked storage or a refused replaceState: the address keeps `_v`, which is only untidy.
  }
};

/**
 * Call when a lazy chunk loaded successfully. Clears the attempt counter, but
 * only once the last attempt is a whole episode old, so a page whose entry
 * loads while its route chunk still 404s keeps its spent attempts.
 */
export const markChunkLoadSucceeded = (): void => {
  stripRecoveryCacheBuster();
  try {
    const rawLast = sessionStorage.getItem(RELOAD_FLAG);
    if (rawLast === null && sessionStorage.getItem(RELOAD_COUNT) === null) return;
    if (Date.now() - (Number(rawLast || "0") || 0) < CHUNK_RELOAD_EPISODE_MS) return;
    sessionStorage.removeItem(RELOAD_FLAG);
    sessionStorage.removeItem(RELOAD_COUNT);
  } catch {
    // Storage blocked: there is no counter to clear, so silence is correct.
  }
};

/**
 * The visitor left the page that was waiting on a scheduled retry (Q982 (2)).
 *
 * A retry scheduled for later (attempt 2+, CHUNK_RELOAD_SCHEDULE_MS) fired
 * whatever happened meanwhile, so someone who tapped "Go Home" or any working
 * link off a broken route was reloaded out of the page they had moved to,
 * ~5-40 s later, with no warning. RouteErrorBoundary calls this when the
 * pathname changes under its quiet "updating" state. Only a PENDING retry is
 * dropped: a reload already under way (hardReloadBypassCache) is not, and the
 * attempt is not spent (a scheduled retry writes its attempt when it fires).
 * Returns whether a retry was dropped.
 */
export const cancelPendingChunkRetry = (): boolean => {
  if (!pendingRetry && !pendingOnlineRetry) return false;
  if (pendingRetry) clearTimeout(pendingRetry);
  pendingOnlineRetry?.();
  pendingRetry = null;
  pendingOnlineRetry = null;
  setRecoveryReloadInFlight(false);
  return true;
};

/** Test-only: drop any scheduled retry. */
export const __resetChunkReloadForTests = (): void => {
  if (pendingRetry) clearTimeout(pendingRetry);
  pendingRetry = null;
  pendingOnlineRetry?.();
  pendingOnlineRetry = null;
  setRecoveryReloadInFlight(false);
  speculativePrefetchesInFlight = 0;
  lateBackgroundImports = 0;
  for (const k of Object.keys(backgroundImportFailures)) delete backgroundImportFailures[k];
  failedAssetUrls.clear();
  clearPageLeaving();
  lastDecline = null;
  scrubbedRecoveryMarker = 0;
  if (scrubTimer) clearInterval(scrubTimer);
  scrubTimer = null;
};

/**
 * Every /assets/*.js this document failed to load. WebKit keeps a failed
 * module load in its in-process memory cache and replays it to the next
 * document without asking the server, so the recovery reload (automatic or
 * Try Again) failed on the same file even once it was reachable again:
 * measured in Playwright WebKit behind a real 404 (no-store) proxy, the
 * reloaded page never re-requested the route chunk and showed the error card
 * again. hardReloadBypassCache refetches these with cache: "reload" first,
 * which replaces the cached failure. The same fix lives in index.html's boot
 * watchdog for the entry graph.
 */
const failedAssetUrls = new Set<string>();

/** Registered once by main.tsx: records the URL of every failed /assets/*.js load. */
export const trackFailedAssetLoads = (): void => {
  window.addEventListener(
    "error",
    (event) => {
      const el = event.target as { src?: unknown; href?: unknown } | null;
      if (!el || (el as unknown) === window) return;
      const raw = typeof el.src === "string" && el.src ? el.src : typeof el.href === "string" ? el.href : "";
      try {
        const u = new URL(raw, window.location.href);
        if (u.origin === window.location.origin && /^\/assets\/[^/]+\.js$/.test(u.pathname)) failedAssetUrls.add(u.pathname);
      } catch {
        /* raw is not a parseable URL, so it cannot be one of our /assets chunks: nothing to record, and this listener must never throw into the page. */
      }
    },
    true,
  );
};


/**
 * Force-reload that purges any cached service-worker / Cache Storage entry
 * before navigating. Required when a chunk load error happens because the
 * SW is serving a stale module map; a plain `location.reload()` would just
 * hand back the same stale page.
 */
export const hardReloadBypassCache = async () => {
  // OFFLINE GUARD — do not run the destructive recovery when there is no
  // network. This function unregisters every service worker and deletes every
  // Cache Storage entry, which is correct for a stale deploy and catastrophic
  // when the user is simply offline: it destroys the precache (including
  // offline.html) and the html-pages cache, i.e. the app's entire ability to
  // work without a network. The following navigation then has no service
  // worker AND no server, so the user gets the browser's own error page.
  //
  // This is not hypothetical — it is why offline.html never appeared. Offline,
  // a lazy route chunk fails with "Failed to fetch dynamically imported
  // module", which isChunkLoadError matches first, so an offline navigation
  // was self-destructing on every attempt (verified 2026-08-10 against a built
  // dist with the server stopped).
  //
  // Offline is not recoverable by reloading, so the honest response is to do
  // nothing here and let the caller fall through to its normal error UI —
  // which is the in-app offline state, or offline.html on a cold navigation.
  //
  // FTU-1125: a false navigator.onLine is only a hint (connectivity.ts). Ask
  // the backend before giving up: if it answers, this is a stale deploy and
  // the reload goes ahead.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    // Quiet while the backend is asked: the errors the flag below exists for
    // arrive on the very next microtasks.
    const wasInFlight = isRecoveryReloadInFlight();
    setRecoveryReloadInFlight(true);
    if (await settleOfflineHint()) {
      setRecoveryReloadInFlight(wasInFlight);
      // The caller already spent an attempt and may be showing "updating".
      // Give the attempt back so going offline mid-recovery does not use up
      // the retry budget for when the network returns.
      refundAttempt();
      return;
    }
  }
  // Set synchronously, before the first await: the errors this flag exists for
  // arrive on the very next microtasks.
  setRecoveryReloadInFlight(true);
  // A hung unregister or cache delete must not strand the page on
  // "updating": each purge step gets a bounded wait, then we reload anyway.
  const bounded = (p: Promise<unknown>) =>
    Promise.race([p, new Promise((r) => setTimeout(r, PURGE_STEP_TIMEOUT_MS))]);
  try {
    if ("serviceWorker" in navigator) {
      await bounded(
        navigator.serviceWorker.getRegistrations().then((regs) =>
          Promise.all(regs.map((r) => r.unregister().catch(() => null))),
        ),
      );
    }
  } catch {
    /* swallow — proceed to caches + reload */
  }
  try {
    if ("caches" in window) {
      await bounded(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k).catch(() => null)))));
    }
  } catch {
    /* swallow — proceed to reload */
  }
  try {
    if (failedAssetUrls.size > 0 && typeof fetch === "function") {
      await bounded(
        Promise.all(
          [...failedAssetUrls].map((u) => fetch(u, { cache: "reload", credentials: "same-origin" }).catch(() => null)),
        ),
      );
    }
  } catch {
    /* swallow — proceed to reload */
  }
  // The page started to be left during the purge: do not eat that navigation.
  // Give back the attempt the caller spent, and drop the quiet state in case
  // the unload is cancelled.
  if (pageLeaving) {
    refundAttempt();
    setRecoveryReloadInFlight(false);
    return;
  }
  // Add a cache-buster query param so the browser fetches fresh HTML
  // instead of serving the cached response.
  const url = new URL(window.location.href);
  url.searchParams.set("_v", String(Date.now()));
  window.location.replace(url.toString());
};

/**
 * Why the most recent recoverFromChunkError() call declined (Q2544).
 *
 * 2026-10-31 23:30Z (error_logs 553a93b4, release 0f7ef0ce, Chrome 156 on a
 * Mac): /jobs showed "This page hit a problem." for a genuinely stale chunk
 * (SmsPhonePrompt-DdoLsp0o.js: 200 on the 0f7ef0ce deployment, 404 on the
 * ffeb980af4 deployment created 23:14:39Z), so recovery declined, and the
 * report could not say why: offline, attempts spent, or blocked storage
 * after a recovery reload all look the same in error_logs. The boundaries
 * now put this on the report's context, so the next one names its cause.
 */
export type ChunkRecoveryDecline = {
  reason: "offline" | "attempts_spent" | "storage_blocked_after_reload" | "page_leaving";
  count: number;
  lastAttemptAgoMs: number | null;
  onLine: boolean | null;
};
let lastDecline: ChunkRecoveryDecline | null = null;

/** The reason the latest recovery declined, or null when it started (or was never asked). */
export const getChunkRecoveryDecline = (): ChunkRecoveryDecline | null => lastDecline;

const declined = (reason: ChunkRecoveryDecline["reason"], state: { count: number; last: number }, now: number): false => {
  lastDecline = {
    reason,
    count: state.count,
    lastAttemptAgoMs: state.last > 0 ? now - state.last : null,
    onLine: typeof navigator !== "undefined" ? navigator.onLine : null,
  };
  return false;
};

/**
 * Recover from a stale-chunk error with a bounded retry, on
 * CHUNK_RELOAD_SCHEDULE_MS (decided by decideChunkReload):
 *   attempt 1: immediately;
 *   attempts 2..MAX: each a little later, because a reload can land on the old
 *              build mid-deploy (Q199), then none. The cap is a sessionStorage
 *              counter, so it holds across the reloads themselves and can
 *              never loop.
 *
 * Returns true when a reload is starting now OR is scheduled: either way this
 * page is on its way out, so the caller shows its quiet reloading state, never
 * the error card (Q199: the card during the wait was the error the visitor
 * saw). Returns false only when recovery is over (offline, or the attempts are
 * spent): then the caller shows its honest error card.
 */
export const recoverFromChunkError = (): boolean => {
  // Checked here too (decideChunkReload also refuses offline) so the early
  // return below cannot touch storage for an offline failure.
  lastDecline = null;
  // FTU-1125: only a CONFIRMED offline gives up here. A false navigator.onLine
  // alone is a hint: the retry below asks the backend first (settleThen).
  if (isConfirmedOffline()) return declined("offline", { count: 0, last: 0 }, Date.now());
  // Leaving: a WebKit-cancelled import of the page being left, not a stale
  // deploy. No reload, no attempt spent (see pageLeaving). Recorded, so a report
  // of it names its cause instead of none (error_logs 4903ad95, 11-24).
  if (pageLeaving) return declined("page_leaving", { count: 0, last: 0 }, Date.now());
  const now = Date.now();
  const state = readState();
  const decision = decideChunkReload(state, now, false);
  if (!decision.reload) {
    // Still failing after the cap: keep the episode alive, so a page that
    // errors steadily never ages out into a fresh round of reloads.
    try {
      sessionStorage.setItem(RELOAD_FLAG, String(now));
    } catch {
      /* no storage: nothing to extend, and nothing reloads either */
    }
    return declined("attempts_spent", state, now);
  }

  // The browser hints offline: take the scheduled path, which settles the hint before reloading.
  if (decision.delayMs <= 0 && !isOffline()) {
    // Without working storage the counter reads 0 on every load, so the only
    // marker that survives the reload is our own `_v` cache-buster. Attempt 1
    // proceeds only if this page is not itself a recent recovery reload; any
    // later attempt requires the counter to have persisted.
    if (!writeAttempt(state.count + 1)) {
      if (state.count > 0 || landedFromRecentRecoveryReload()) return declined("storage_blocked_after_reload", state, now);
    }
    void hardReloadBypassCache();
    return true;
  }

  if (!pendingRetry && !pendingOnlineRetry) {
    // Committed to reloading: from now until the page goes away, errors from
    // the dead chunk are symptoms, not new failures (see recoveryReloadInFlight).
    setRecoveryReloadInFlight(true);
    const fire = () => {
      pendingRetry = null;
      pendingOnlineRetry = null;
      // The browser hints offline at fire time: ask the backend, and if it is
      // really offline wait for the network rather than give up, so the quiet
      // state this page is showing still ends in a reload (FTU-1125).
      if (isOffline()) {
        settleThen(reloadNow);
        return;
      }
      reloadNow();
    };
    const reloadNow = () => {
      // Leaving at fire time: try again once the page is plainly still here,
      // without spending an attempt (see pageLeaving).
      if (pageLeaving) {
        pendingRetry = setTimeout(fire, LEAVING_CLEAR_MS);
        return;
      }
      // Re-check at fire time: another boundary may have spent the attempt.
      // No working storage on attempt 1 (count 0): go ahead unless this page is
      // itself a recent recovery reload, as the immediate path does.
      const current = readState();
      if (
        !decideChunkReload(current, Date.now(), false).reload ||
        (!writeAttempt(current.count + 1) && (current.count > 0 || landedFromRecentRecoveryReload()))
      ) {
        setRecoveryReloadInFlight(false);
        return;
      }
      void hardReloadBypassCache();
    };
    pendingRetry = setTimeout(fire, decision.delayMs);
  }
  return true;
};

/**
 * The ONE hand-off for an on-demand import that failed OUTSIDE an error boundary: createLazyModule
 * (lazyModule.ts), optionalLazy (optionalLazy.ts) and loadModule (loadModule.ts, through onStaleChunkLoad below).
 *
 * THE HOLE THIS CLOSES (error_logs e9286ab7, 2026-11-08 22:05Z, /jobs, a real member, release 696580b0dd):
 * "Failed to fetch dynamically imported module: .../assets/dockSheets-D9MaR0It.js", source
 * MobileNav.loadDockSheets. A deploy had changed the chunk's hash. createLazyModule reported every failed import as
 * a member error and retried the dead hashed file on the next start(); it never asked the stale-chunk recovery the
 * boundaries and main.tsx's vite:preloadError use, so the dock's sheets stayed missing until a manual reload.
 *
 * Same rule as the boundaries: a stale chunk while a recovery reload is already in flight is a symptom (quiet); a
 * fresh one starts the bounded recovery (recoverFromChunkError: CHUNK_RELOAD_SCHEDULE_MS, a session counter, never
 * offline). Returns true when the page is on its way to a reload, so the caller stays quiet; false when the caller
 * must report: not a chunk error, or recovery declined (attach getChunkRecoveryDecline() to say why).
 *
 * backgroundImport deliberately does NOT use this (Q131: nothing on screen needs that module, and a reload for it
 * wiped "Application sent!"). src/test/lazyLoadersUseChunkRecovery.test.ts holds every loader helper to this rule.
 */
export const handOffStaleChunk = (err: unknown): boolean => {
  if (!isChunkLoadError(err)) return false;
  if (isRecoveryReloadInFlight()) return true;
  return recoverFromChunkError();
};

// loadModule.ts cannot import this file (this file imports it), so the hand-off is registered here, at boot.
onStaleChunkLoad(handOffStaleChunk);
