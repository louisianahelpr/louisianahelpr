/**
 * Helpr analytics — first-party, privacy-respecting.
 *
 * Writes event rows to `analytics_events` in Supabase. No third-party SDK,
 * no IDFA, nothing that needs ATT. App Store reviewers don't flag this.
 *
 * Usage:
 *   import { track, AhaEvent } from "@/lib/analytics";
 *   track(AhaEvent.JobPosted, { budget_cents: 2500, parish: "Orleans" });
 */
import { automationReason } from "@/lib/automatedBrowser";
import { backgroundImport } from "@/lib/chunkReload";
import { postRows } from "@/lib/restInsert";
import { sessionKnown, whenSessionKnown } from "@/lib/sessionKnown";
import { bareAddress, redactInviteToken } from "@/lib/redactInviteToken";

type AnalyticsEventRow = {
  event: string;
  user_id: string | null;
  properties: Record<string, unknown>;
  url: string | null;
  referrer: string | null;
  platform: string;
};

// PostHog is dynamically imported (NOT statically) to keep posthog-js
// out of the initial bundle — Lighthouse "Reduce unused JavaScript"
// flagged it at ~60KB / 55% unused. Lazy import resolves to a no-op
// until initPostHog() runs in main.tsx.
async function fanOutToPostHog(event: string, props: Record<string, unknown>) {
  try {
    const { captureEvent } = await backgroundImport(() => import("@/lib/posthog"), "posthog");
    captureEvent(event, props);
  } catch {
    /* analytics must never break the app */
  }
}

/**
 * Curated list of "aha moment" + funnel events. Adding the type up here
 * keeps event names consistent and makes them easy to grep.
 *
 * Every member is emitted by at least one `track(` call: a declared name no
 * code sends is a funnel step that reads as zero forever (Q222 removed
 * profile_completed, first_payout_received, error_shown, app_crashed).
 * src/test/analyticsFreshness.test.ts fails on a member nothing emits.
 */
export const AhaEvent = {
  // Activation funnel
  SignupStarted: "signup_started",
  SignupStepCompleted: "signup_step_completed",
  SignupStepValidationFailed: "signup_step_validation_failed",
  SignupCompleted: "signup_completed",
  // Q2090: complete-signup's request never got an answer and the form sent it once more
  // (src/pages/auth/signup/retrySignupCompletion.ts); props say how the second send ended.
  SignupCompletionRetried: "signup_completion_retried",
  EmailVerified: "email_verified",
  // Aha moments — moments where users "get it"
  FirstJobPosted: "first_job_posted",
  FirstJobApplication: "first_job_application_sent",
  FirstHelperHired: "first_helper_hired",
  FirstJobAccepted: "first_job_accepted",
  FirstJobCompleted: "first_job_completed",
  FirstReviewLeft: "first_review_left",
  FirstFiveStarReview: "first_five_star_review",
  FirstPaymentCollected: "first_payment_collected",
  // Engagement
  JobPosted: "job_posted",
  JobApplied: "job_applied",
  JobAccepted: "job_accepted",
  JobCompleted: "job_completed",
  PaymentMade: "payment_made",
  PayoutSetupStarted: "payout_setup_started",
  PayoutSetupCompleted: "payout_setup_completed",
  ReviewLeft: "review_left",
  // Flow audit 11-23 (A2/A3): log in, password reset, Declutter buying and posting had no events at all, so a broken
  // step read as a quiet one (the same blind spot that hid the 11-13 sign-up break for 10 days). Properties carry a
  // method, a reason code or a public item id only: never an email, name or amount.
  LoginSucceeded: "login_succeeded",
  LoginFailed: "login_failed",
  LoginRedirectStarted: "login_redirect_started",
  PasswordResetRequested: "password_reset_requested",
  PasswordResetSent: "password_reset_sent",
  PasswordResetFailed: "password_reset_failed",
  DeclutterSaved: "declutter_saved",
  DeclutterGuestTap: "declutter_guest_tap",
  DeclutterOfferStarted: "declutter_offer_started",
  DeclutterOfferSent: "declutter_offer_sent",
  DeclutterCartAdded: "declutter_cart_added",
  DeclutterCheckoutStarted: "declutter_checkout_started",
  DeclutterCheckoutCompleted: "declutter_checkout_completed",
  DeclutterPostStarted: "declutter_post_started",
  DeclutterPostSubmitted: "declutter_post_submitted",
  DeclutterPostLive: "declutter_post_live",
  // Retention
  AppOpenedFromPush: "app_opened_from_push",
  AppOpenedFromDeepLink: "app_opened_from_deep_link",
  PushReceivedForeground: "push_received_foreground",
  // Friction
  PermissionDenied: "permission_denied",
  // Forced /login bounce from ProtectedRoute when the profile fetch fails.
  // Pair with a Sentry rule on `tags.source: ProtectedRoute.profileFetchError`
  // so the next has_role-style regression pages within minutes instead of
  // taking hours to diagnose (see PR #355, PR #358).
  ForcedLogoutBounce: "forced_logout_bounce",
  // Performance: one real-user Navigation Timing sample per cold load
  // (src/lib/pageLoadTiming.ts, Q762), read by scripts/slo.mjs for the p95
  // page-load target on web and in the app.
  PageLoad: "page_load",
} as const;

type EventName = typeof AhaEvent[keyof typeof AhaEvent] | (string & {});

const queue: AnalyticsEventRow[] = [];
/** Rows tracked before the stored session was readable (Q1463). */
const unattributed = new WeakSet<AnalyticsEventRow>();
let flushTimer: number | null = null;

const ANALYTICS_COLUMNS = ["event", "user_id", "properties", "url", "referrer", "platform"] as const;

// Plain fetch, not supabase-js (Q162): a failed supabase-client chunk is cached
// for the whole document, so the lazy-import path lost every batch for the
// rest of the session. The insert policy pins user_id to auth.uid(), so a batch
// sent WITHOUT a session (no token, expired, or the anon retry) must carry
// user_id null, or RLS refuses all of it (the Q110 class).
async function flush({ leaving = false }: { leaving?: boolean } = {}) {
  if (queue.length === 0) return;
  const batch = queue.splice(0, queue.length);
  if (batch.some((r) => unattributed.has(r))) {
    // Leaving (the page went hidden): send now with whatever session can be
    // read now. Waiting up to SESSION_KNOWN_CAP_MS for the app's Keychain
    // restore could outlast the page (iOS freezes it), and an unsent batch is
    // lost with it; an anonymous row beats no row (Q1673).
    if (!leaving) await whenSessionKnown();
    const id = resolveUserId();
    for (const r of batch) if (unattributed.delete(r)) r.user_id = id;
  }
  // Never throws; a failed batch is dropped, not reported (no recursion).
  await postRows(
    "analytics_events",
    ANALYTICS_COLUMNS,
    (asUser) => (asUser ? batch : batch.map((r) => ({ ...r, user_id: null }))),
    { waitForSession: !leaving },
  );
}

function schedule() {
  if (flushTimer != null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flush();
  }, 1500);
}

let cachedUserId: string | null = null;

function resolveUserId(): string | null {
  if (cachedUserId) return cachedUserId;
  try {
    // Supabase v2 stores under a key shaped like `sb-<project-ref>-auth-token`.
    const ks = Object.keys(localStorage).filter((k) => k.startsWith("sb-") && k.endsWith("-auth-token"));
    for (const k of ks) {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const id = parsed?.user?.id ?? parsed?.currentSession?.user?.id;
      if (id) {
        cachedUserId = id;
        return id;
      }
    }
  } catch { /* ignore */ }
  return null;
}

/**
 * Campaign parameters copied onto every event, when the current URL carries them.
 *
 * `url` stores `window.location.pathname` ONLY — the query string is dropped —
 * so before this, `analytics_events` could not answer "which post drove that
 * signup" even in principle. Not for want of tagging: the tag arrived, was
 * captured by PostHog, and was thrown away on our own side.
 *
 * This is an ALLOWLIST rather than `location.search`, deliberately. Capturing
 * the whole query string would mean every future param is logged by default,
 * including any that turns out to carry something private — and an analytics
 * table is the wrong place to find that out. Today `/reset-password` reads its
 * token from `location.hash`, which never reaches `search`; that is luck, not a
 * guarantee, and an allowlist does not depend on it staying true.
 */
const CAMPAIGN_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "fbclid",
  "gclid",
] as const;

/** The campaign params present on the current URL, or `{}`. Never throws. */
function campaignProps(): Record<string, string> {
  try {
    const q = new URLSearchParams(window.location.search);
    const out: Record<string, string> = {};
    for (const key of CAMPAIGN_PARAMS) {
      const v = q.get(key);
      // Bounded: a hostile or malformed link should not push a large string
      // into every row of the events table.
      if (v) out[key] = v.slice(0, 200);
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Track an event. Non-blocking — fires and forgets. Buffered for 1.5s
 * before flushing to cut request volume on the dashboard.
 */
export function track(event: EventName, props: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  // Caller-supplied props win: an explicit value beats one scraped from the URL.
  const campaign = campaignProps();
  // Q2112: a robot's event is TAGGED, not dropped (journeys
  // assert events fire), and never reaches PostHog. Set last so a caller's
  // props cannot clear it. The database tags seed users and local origins too.
  const automation = automationReason();
  const base = Object.keys(campaign).length ? { ...campaign, ...props } : props;
  const row: AnalyticsEventRow = {
    event,
    user_id: resolveUserId(),
    properties: automation ? { ...base, automated: true, automation } : base,
    url: redactInviteToken(window.location.pathname),
    referrer: bareAddress(document.referrer) || null,
    platform: (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() ?? "web",
  };
  // Before the app's Keychain restore lands the session is unreadable, not
  // absent (Q1463): the row is attributed at flush, once it is.
  if (!sessionKnown()) unattributed.add(row);
  queue.push(row);
  schedule();
  // Fan out to PostHog (lazy-loaded). No-op until initPostHog() runs.
  if (!automation) void fanOutToPostHog(event, props);
}

if (typeof window !== "undefined") {
  // Best-effort flush on page hide.
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush({ leaving: true });
  });
}
