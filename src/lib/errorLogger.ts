/**
 * Lightweight error reporter — no third-party SDK, no DSN required.
 *
 * Writes structured error events to the `error_logs` table in Supabase, with
 * a plain fetch: no lazily loaded chunk it depends on can fail (Q161).
 * Use this everywhere you would have used Sentry.captureException().
 *
 * When you're ready to add Sentry later, swap the body of `report()` to
 * call Sentry.captureException(err, { extra }) and you're done.
 */

import { noteRecentError } from "@/lib/bugReportTrail";
import { postRows } from "./restInsert";
import { Capacitor } from "@capacitor/core";
import type { Json } from "@/integrations/supabase/types";
import { backgroundImport, getBackgroundImportFailures, getChunkRecoveryDecline, isChunkLoadError, isPageLeaving, onBackgroundImportFailure } from "@/lib/chunkReload";
import { onModuleUnavailable } from "@/lib/loadModule";
import { isAutomatedBrowser, isKnownCrawler, isServerRuntime } from "@/lib/automatedBrowser";
import { announcePermissionDenied, holdDenial, isPermissionDenied, isSessionLossNoise, isSignedInNoise, isSignedOutNoise, releaseHeldDenials } from "@/lib/permissionDenied";
import { isTwoStepRequired } from "@/lib/twoStep";
import { redactInviteToken } from "@/lib/redactInviteToken";
import { isEnvironmentNoiseMessage } from "@/lib/clientNoise";
import { isNetworkFailure } from "@/lib/networkFailure";

// ── Tunables ─────────────────────────────────────────────────────────
const MESSAGE_MAX_CHARS = 1000;
const STACK_MAX_CHARS = 4000;
const URL_MAX_CHARS = 500;
const USER_AGENT_MAX_CHARS = 500;
const FLUSH_DEBOUNCE_MS = 250;

// Patterns that look like secrets in error messages or stacks. Each is
// substituted with a redacted marker so we never persist credentials in
// error_logs (recovery tokens, JWTs, bearer auths, OpenID id_tokens).
const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /[Bb]earer\s+[A-Za-z0-9._\-+/=]+/g, replacement: "Bearer <redacted>" },
  { pattern: /eyJ[A-Za-z0-9._-]{20,}/g, replacement: "<redacted-jwt>" },
  { pattern: /\?token=[^&\s"']+/g, replacement: "?token=<redacted>" },
  { pattern: /\?code=[^&\s"']+/g, replacement: "?code=<redacted>" },
  { pattern: /sb_secret_[A-Za-z0-9._-]+/g, replacement: "sb_secret_<redacted>" },
];

// Exported for unit tests. Production code should call report() instead.
export function _redact(input: string | null | undefined): string | null {
  return redact(input);
}

// Exported for unit tests.
export function _sanitizeUrl(url: string | null | undefined): string | null {
  return sanitizeUrl(url);
}

// Exported for unit tests.
/** Test seam for describeUnknownError. */
export function _describeUnknownError(err: unknown): string {
  return describeUnknownError(err);
}

export function _isDevEnvironment(stack: string | null | undefined): boolean {
  return isDevEnvironment(stack);
}

function redact(input: string | null | undefined): string | null {
  if (!input) return input ?? null;
  let out = input;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

// Strip query string from a URL string while keeping origin + pathname.
// Avoids leaking ?token=... / ?code=... into error_logs.url.
function sanitizeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url, typeof window !== "undefined" ? window.location.origin : "https://localhost");
    return redactInviteToken(u.origin + u.pathname).slice(0, URL_MAX_CHARS);
  } catch {
    // Not a URL, just a pathname or filename — strip ?query manually.
    return redactInviteToken(url.split("?")[0]).slice(0, URL_MAX_CHARS);
  }
}

// Conservative dev-environment detection. Errors from local dev should
// never reach the production error_logs table — they're noise.
function isDevEnvironment(stack: string | null | undefined): boolean {
  if (typeof window === "undefined") return false;
  // The native iOS/Android shell serves from capacitor://localhost (and
  // Android's https://localhost), so hostname === "localhost" here would
  // otherwise silently drop EVERY real native crash. A native platform is
  // never the dev environment — bail before the hostname checks.
  if (Capacitor.isNativePlatform()) return false;
  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) return true;
  if (stack && (stack.includes("localhost:") || stack.includes("@vite/client"))) return true;
  return false;
}

// ── Persistence: a plain fetch, never a lazily loaded chunk (Q161) ────
// This used to import the supabase client through backgroundImport(). The
// browser caches a failed dynamic import() for the life of the document, so
// one transient failure of that chunk dropped every later report() in the
// session, and the reports that would have explained the failure were the
// first ones lost. `fetch` is always there, and it keeps supabase-js out of
// the entry chunk just as the lazy import did. The request mirrors what
// `supabase.from("error_logs").insert(batch)` sent (postgrest-js insert()):
// POST /rest/v1/error_logs?columns=..., apikey, Authorization (the session's
// access token, else the key), Content-Type json, Content-Profile public.
const ERROR_LOG_COLUMNS = ["user_id", "severity", "message", "stack", "url", "user_agent", "tags", "context"] as const;
/** What the persistence path has done this document (rows, not requests). */
const persistStats = { attempted: 0, persisted: 0, failed: 0, lastStatus: 0 };
/** Test seam: a snapshot of persistStats. */
export function _persistStats(): Readonly<typeof persistStats> {
  return { ...persistStats };
}

async function postErrorLogs(batch: ErrorLogRow[]): Promise<boolean> {
  persistStats.attempted += batch.length;
  // user_id is always null here (the server stamps it from the token, Q106),
  // so the body is the same for either auth.
  const status = await postRows("error_logs", ERROR_LOG_COLUMNS, () => batch);
  persistStats.lastStatus = status;
  // Counted, never reported: reporting a logging failure through the logger
  // would recurse on itself.
  const ok = status >= 200 && status < 300;
  if (ok) persistStats.persisted += batch.length;
  else persistStats.failed += batch.length;
  return ok;
}

// Sentry + PostHog are dynamically imported to keep ~100KB of vendor code out
// of the entry chunk (main.tsx → errorLogger → sentry/posthog would defeat the
// deferred init). Loaded SEPARATELY, so one failed chunk does not silence the
// other too; each failure is counted and surfaced by backgroundImport (Q161).
async function fanOutToObservability(err: unknown, extra: Record<string, unknown>, severity: Severity) {
  await Promise.all([
    backgroundImport(() => import("@/lib/sentry"), "sentry")
      .then(({ captureException }) => captureException(err, extra, severity))
      .catch(() => {
        /* counted and reported once by backgroundImport; observability must never break the app */
      }),
    backgroundImport(() => import("@/lib/posthog"), "posthog")
      .then(({ captureException }) => captureException(err, extra))
      .catch(() => {
        /* counted and reported once by backgroundImport; observability must never break the app */
      }),
  ]);
}

// ── Public types ─────────────────────────────────────────────────────
type Severity = "info" | "warning" | "error" | "fatal";

interface ReportOptions {
  severity?: Severity;
  tags?: Record<string, string | number | boolean>;
  context?: Record<string, unknown>;
  /** Surface a toast to the user. Default false — silent reporting. */
  notifyUser?: boolean;
  /**
   * Q2347 (lead decision 2026-11-02): count it in our own error_logs only,
   * never in Sentry or PostHog. For an EXPECTED diagnostic (the app handled
   * the case as designed) that we still want to count: Sentry turns every
   * issue into an alert-ledger item and a queue item.
   */
  localOnly?: boolean;
}

interface ErrorLogRow {
  user_id: string | null;
  severity: Severity;
  message: string;
  stack: string | null;
  url: string | null;
  user_agent: string | null;
  tags: Record<string, string | number | boolean>;
  context: Json;
}

// ── Queue + flush ────────────────────────────────────────────────────
const queue: ErrorLogRow[] = [];
let flushing = false;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  pendingTimer = null;
  // Backstop for any row queued outside report(): nothing leaves a build or script for prod (isServerRuntime).
  if (isServerRuntime()) return;
  if (flushing || (queue.length === 0 && bgFailureRetry.length === 0)) return;
  flushing = true;
  // A "background import failed" row whose earlier post failed rides along
  // with the next flush (Q172); it never schedules one of its own.
  const batch = [...bgFailureRetry.splice(0, bgFailureRetry.length), ...queue.splice(0, queue.length)];
  try {
    settleBackgroundFailureRows(batch, await postErrorLogs(batch));
  } finally {
    flushing = false;
    // Rows queued while this batch was in flight saw no timer to join and
    // scheduled none of their own (the timer is cleared on entry); pick them up.
    if (queue.length > 0) scheduleFlush();
  }
}

/** Coalesce multiple reports in a tight burst into a single flush. */
function scheduleFlush() {
  if (pendingTimer === null) {
    pendingTimer = setTimeout(flush, FLUSH_DEBOUNCE_MS);
  }
}

// ── Failed background imports (Q161) ─────────────────────────────────
// analytics, posthog and sentry still load lazily, and each caller's catch
// drops what it was sending. A failed chunk stays failed for the whole
// document, so that loss is total and was silent. Say so ONCE per module per
// session, through the fetch path above, which depends on no chunk.
//
// Q172: the session flag is written only once the row has PERSISTED (a 2xx).
// It used to be written at claim time, before the POST, so one failed POST
// lost the report for the rest of the session. Now the in-memory claim stops
// duplicates while a row is queued or in flight, and a failed POST keeps the
// row for the next flush, at most BG_FAILURE_MAX_SENDS sends per module per
// document, so a dead endpoint cannot make it spam.
const BG_FAILURE_FLAG_PREFIX = "helpr_bg_import_failed_reported:";
const BG_FAILURE_MAX_SENDS = 3;
const bgFailureReportedInMemory = new Set<string>();
const bgFailureSends = new Map<string, number>();
const bgFailureRetry: ErrorLogRow[] = [];

function claimBackgroundFailureReport(name: string): boolean {
  if (bgFailureReportedInMemory.has(name)) return false;
  try {
    // Persisted earlier this session (before a reload): already reported.
    if (sessionStorage.getItem(BG_FAILURE_FLAG_PREFIX + name)) return false;
  } catch {
    // No sessionStorage: the in-memory set still caps it at one per document.
  }
  bgFailureReportedInMemory.add(name);
  return true;
}

/** After a POST: mark persisted failure rows reported, keep failed ones for the next flush. */
function settleBackgroundFailureRows(batch: ErrorLogRow[], ok: boolean) {
  for (const row of batch) {
    if (row.tags.source !== "backgroundImport") continue;
    const name = String(row.tags.module);
    if (ok) {
      try {
        sessionStorage.setItem(BG_FAILURE_FLAG_PREFIX + name, String(Date.now()));
      } catch {
        // No sessionStorage: the in-memory claim (never released) caps it at one per document.
      }
      continue;
    }
    const sends = (bgFailureSends.get(name) ?? 0) + 1;
    bgFailureSends.set(name, sends);
    // Past the cap the claim stays held, so the module is not reported again this document.
    if (sends < BG_FAILURE_MAX_SENDS) bgFailureRetry.push(row);
  }
}

function noteBackgroundImportFailure(name: string, err: unknown) {
  if (isServerRuntime()) return;
  const rawStack = err instanceof Error ? (err.stack ?? null) : null;
  if (isDevEnvironment(rawStack)) return;
  if (!claimBackgroundFailureReport(name)) return;
  const context: Record<string, Json> = {
    error: (redact(describeUnknownError(err)) ?? "").slice(0, MESSAGE_MAX_CHARS),
    failures: getBackgroundImportFailures(),
  };
  if (typeof __APP_COMMIT_FULL__ !== "undefined" && __APP_COMMIT_FULL__ !== "dev") {
    context.release = __APP_COMMIT_FULL__;
  }
  queue.push({
    user_id: null,
    severity: "warning",
    message: `background import failed: ${name}`.slice(0, MESSAGE_MAX_CHARS),
    stack: redact(rawStack)?.slice(0, STACK_MAX_CHARS) ?? null,
    url: sanitizeUrl(typeof window !== "undefined" ? window.location.href : null),
    user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, USER_AGENT_MAX_CHARS) : null,
    // A crawler's renderer fails lazy chunks all day (meta-webindexer, 2026-12-01): tag its row as report() does,
    // so it never counts as a real visitor's error.
    tags: isAutomatedBrowser() || isKnownCrawler() ? { source: "backgroundImport", module: name, automated: true } : { source: "backgroundImport", module: name },
    context,
  });
  // No fan-out: the module that failed may be sentry or posthog itself.
  scheduleFlush();
}

onBackgroundImportFailure(noteBackgroundImportFailure);
// A lazy module that came back empty with no reload to follow (loadModule.ts untilReload): a real failure.
onModuleUnavailable((err) => report(err, { severity: "warning", tags: { source: "loadModule.untilReload" } }));

/** Test-only: forget which failures were already reported this session. */
export function _resetBackgroundFailureReportsForTests() {
  bgFailureReportedInMemory.clear();
  bgFailureSends.clear();
  bgFailureRetry.length = 0;
  try {
    for (const k of Object.keys(sessionStorage)) {
      if (k.startsWith(BG_FAILURE_FLAG_PREFIX)) sessionStorage.removeItem(k);
    }
  } catch {
    /* no storage, nothing to clear */
  }
}

// ── Public API ───────────────────────────────────────────────────────
/**
 * A message for anything that can be thrown or returned as an error.
 *
 * `String(err)` on a plain object is "[object Object]" — and Supabase's
 * PostgrestError / AuthError / StorageError are plain objects with a
 * `message`, not Error instances. Every `report(error)` of a Supabase error
 * therefore reached Sentry and error_logs as "[object Object]" with no
 * stack (PaymentSuccess.confirmPayment, 2026-09-07, three of them in an
 * afternoon and nothing to read). Prefer the object's own message, and
 * carry its code/details/hint so the row says what the database said.
 */
/**
 * The PostgREST fields an Error can carry as own properties: unwrap()
 * (src/lib/supabaseResult.ts) throws an Error copy holding the Supabase
 * error's code/details/hint plus the response status (Q1195).
 */
function postgrestFields(o: Record<string, unknown>): string[] {
  const parts: string[] = [];
  for (const k of ["code", "details", "hint", "status"] as const) {
    const v = o[k];
    if (typeof v === "string" && v) parts.push(`${k}=${v}`);
    else if (typeof v === "number") parts.push(`${k}=${v}`);
  }
  return parts;
}

function describeUnknownError(err: unknown): string {
  if (err instanceof Error) {
    // Q1195: an unwrap()'d read logged its message alone (no PostgREST code),
    // and a refused HEAD count, whose message is "", logged nothing at all.
    // The fields go AFTER " — ": ops_alert_ledger_from_error_log and
    // ops_alert_verify title an alert by split_part(message, ' — ', 1), so
    // an alert's title and fingerprint stay exactly what they were.
    const fields = postgrestFields(err as unknown as Record<string, unknown>);
    if (!fields.length) return err.message;
    return err.message ? `${err.message} — ${fields.join(" · ")}` : fields.join(" · ");
  }
  if (err && typeof err === "object") {
    const o = err as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof o.message === "string" && o.message) parts.push(o.message);
    parts.push(...postgrestFields(o));
    if (parts.length) return parts.join(" · ");
    try {
      const json = JSON.stringify(err);
      if (json && json !== "{}") return json;
    } catch {
      /* circular — fall through */
    }
    // Still nothing: every own property was empty or non-serialisable.
    // "[object Object]" tells the reader NOTHING — six of them landed from
    // PaymentSuccess.confirmPayment on 2026-09-08 AFTER the message/code
    // branch above shipped, so the object had none of those. Name its
    // shape instead, so the next row at least says what kind of thing it
    // was and which keys it carried (enumerable AND inherited getters —
    // a DOMException keeps `name`/`message` on the prototype).
    const proto = Object.getPrototypeOf(o) as { constructor?: { name?: string } } | null;
    const ctor = proto?.constructor?.name;
    const keys = new Set<string>(Object.keys(o));
    for (const k of ["name", "message", "code", "status", "reason"] as const) {
      const v = (o as Record<string, unknown>)[k];
      if (v !== undefined && v !== null && v !== "") keys.add(`${k}=${String(v)}`);
    }
    return `${ctor && ctor !== "Object" ? ctor : "object"}{${[...keys].join(",")}}`;
  }
  return String(err);
}

export function report(err: unknown, opts: ReportOptions = {}) {
  // 2026-11-23: a build or script running app code under Node is not a person (automatedBrowser.ts isServerRuntime).
  if (isServerRuntime()) return;
  // prod error_logs 2026-11-14: a crawler's, host app's or browser's own error
  // (src/lib/clientNoise.ts) ran no line of ours; it is not logged anywhere.
  if (isEnvironmentNoiseMessage(describeUnknownError(err))) return;
  // A 42501 is what an out-of-date bundle gets for a withheld column: send the
  // user down the update path (src/lib/permissionDenied.ts), then log as usual.
  announcePermissionDenied(err);
  // Q1596: a denial after a confirmed session loss is that loss, which
  // ProtectedRoute already reported once; not queued, not sent to Sentry.
  if (isSessionLossNoise(err)) return;
  // Q2507/Q2515: the denials of reads in flight at a sign-out, for a few seconds.
  if (isSignedOutNoise(err)) return;
  // Q2515: the anon (401) denials of reads in flight at a sign-in, for a few seconds.
  if (isSignedInNoise(err)) return;
  // SEC-05: reads refused while the 6-digit code is still owed; the code step is on screen.
  if (isTwoStepRequired(err)) return;
  // Q2295: a grant denial waits for the session-loss check (or DENIAL_HOLD_MS,
  // or pagehide) before it is logged; a confirmed loss drops it.
  if (isPermissionDenied(err)) {
    holdDenial(() => reportNow(err, opts));
    return;
  }
  reportNow(err, opts);
}

/** How long one dropped connection's transport failures count as one row. */
const TRANSPORT_BURST_MS = 3_000;
let lastTransportRowAt = Number.NEGATIVE_INFINITY;

/** Test-only: forget the last transport-failure row. */
export function _resetTransportBurstForTests() {
  lastTransportRowAt = Number.NEGATIVE_INFINITY;
}

/**
 * Audit C7 (11-24): two stale-chunk warnings reached error_logs from the gift guides. 07b49ceb (ScrollToTop, through
 * optionalLazy) said why recovery declined ("offline"); 4903ad95 (SaveForSomeone-CaD0KEHR.js, GiftGuides.loadSaveFor,
 * a loadModule caller that reports by hand) said nothing, so an offline phone, a spent retry budget and a real deploy
 * skew all read the same. Every report of a chunk-load failure now carries the recovery decision, whoever reports it.
 * A chunk load cancelled because the visitor is leaving the page (their own tap; chunkReload.ts pageLeaving) is not a
 * failure: nothing on screen needed it and the next page loads its own chunks, so it is not logged.
 * Guard: src/test/chunkFailureReportsNameTheRecovery.test.ts.
 */
function withChunkRecovery(err: unknown, opts: ReportOptions): ReportOptions | null {
  if (!isChunkLoadError(err)) return opts;
  if (isPageLeaving()) return null;
  if (opts.context && "chunkRecovery" in opts.context) return opts;
  return { ...opts, context: { ...opts.context, chunkRecovery: getChunkRecoveryDecline() } };
}

/**
 * prod error_logs 2026-11-14: "TypeError: Load failed" (WebKit's dropped
 * connection) logged as an ERROR once per read that was in flight: one phone
 * resuming on /messages wrote 8 rows in the same second from 8 callers. The
 * request never reached us; the reads retry or show their own connection
 * copy. A transport failure is a warning, one per burst, and never goes to
 * Sentry (whose beforeSend dropped "Load failed" already). The query cache
 * does the same for its own reads (queryClient.ts noteNetworkBurst).
 */
function quietTransportFailure(err: unknown, opts: ReportOptions): ReportOptions | null {
  if (!isNetworkFailure(err)) return opts;
  const now = Date.now();
  if (now - lastTransportRowAt < TRANSPORT_BURST_MS) return null;
  lastTransportRowAt = now;
  const severity = opts.severity === "info" ? "info" : "warning";
  return { ...opts, severity, localOnly: true };
}

function reportNow(err: unknown, rawOpts: ReportOptions) {
  const chunkOpts = withChunkRecovery(err, rawOpts);
  if (!chunkOpts) return;
  const opts = quietTransportFailure(err, chunkOpts);
  if (!opts) return;
  const isError = err instanceof Error;
  const rawMessage = describeUnknownError(err);
  const rawStack = isError ? err.stack : null;

  if (isDevEnvironment(rawStack)) return;

  const message = (redact(rawMessage) ?? "").slice(0, MESSAGE_MAX_CHARS);
  // "Report a bug" attaches the last few of these, already redacted (Q1028).
  noteRecentError(message);
  const stack = redact(rawStack)?.slice(0, STACK_MAX_CHARS) ?? null;
  const url = sanitizeUrl(typeof window !== "undefined" ? window.location.href : null);
  const userAgent = typeof navigator !== "undefined"
    ? navigator.userAgent.slice(0, USER_AGENT_MAX_CHARS)
    : null;

  // Sanitize context too — callers sometimes accidentally pass raw URLs
  // or tokens. We only redact strings; nested objects pass through.
  const context: Record<string, Json> = {};
  if (opts.context) {
    for (const [k, v] of Object.entries(opts.context)) {
      // Caller context is destined for a jsonb column. Strings are
      // redacted; other values are asserted JSON-serializable.
      context[k] = typeof v === "string" ? redact(v) : (v as Json);
    }
  }

  // Which build threw. The prod-errors issue names the release by this, the
  // way Sentry does; a sha that stops matching prod's build-commit meta is
  // a stale tab, not a regression.
  if (typeof __APP_COMMIT_FULL__ !== "undefined" && __APP_COMMIT_FULL__ !== "dev") {
    context.release = __APP_COMMIT_FULL__;
  }

  queue.push({
    // Always null: the server stamps the caller's id from the request's own
    // token (stamp_error_log_origin, Q106). Sending an id read from
    // localStorage made a guest with a stale stored session send a non-null
    // id under the anon role, RLS refused the insert, and the whole batch
    // was lost silently (Q110).
    user_id: null,
    severity: opts.severity ?? "error",
    message,
    stack,
    url,
    user_agent: userAgent,
    // A test runner's browser (navigator.webdriver) is not a person: the
    // user-error-screen alert skips rows tagged automated (3a8fb52e, a
    // HeadlessChrome boot on a stale deploy, paged as a real guest).
    // A crawler's renderer (Googlebot, meta-webindexer, ...) is not a person either (Q2856, automatedBrowser.ts).
    tags: isAutomatedBrowser() || isKnownCrawler() ? { ...(opts.tags ?? {}), automated: true } : (opts.tags ?? {}),
    context,
  });

  // Fan out to Sentry + PostHog Error Tracking. No-op until their init
  // runs in main.tsx (and the SDKs themselves are lazy-loaded here so
  // they don't bloat the initial bundle).
  // Q2347: a localOnly diagnostic stays in error_logs.
  if (!opts.localOnly) void fanOutToObservability(err, { ...context, ...opts.tags }, opts.severity ?? "error");

  scheduleFlush();
}

/** Wire up global handlers once on app boot. Called from main.tsx. */
export function installGlobalErrorHandlers() {
  if (typeof window === "undefined") return;

  window.addEventListener("error", (event) => {
    report(event.error ?? event.message, {
      tags: { source: "window.onerror" },
      // Strip query strings from filename to avoid leaking auth tokens
      // that landed in the URL of the script that threw.
      context: {
        filename: sanitizeUrl(event.filename),
        lineno: event.lineno,
        colno: event.colno,
      },
    });
  });

  // Q2295: a page going away (a stale-bundle reload, a tab closed) sends the
  // denials still held, so a real denial is never lost to the hold. After a
  // confirmed session loss they were already dropped (markSessionLost).
  window.addEventListener("pagehide", () => {
    releaseHeldDenials();
    if (queue.length > 0) void flush();
  });

  window.addEventListener("unhandledrejection", (event) => {
    report(event.reason, {
      severity: "error",
      tags: { source: "unhandledrejection" },
    });
  });
}
