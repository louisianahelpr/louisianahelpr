/**
 * Scanner-safe email confirmation links (lead, 2026-10-25).
 *
 * The old link was GoTrue's own GET /auth/v1/verify?token=..., which spends the
 * one-time token on the FIRST request. Microsoft and Google link scanners fetch
 * every link in a new email before the person sees it, so the person's own tap
 * found "One-time token not found" (prod auth logs 2026-10-20..25: 30 of those
 * and 13 "email link has expired", against 107 successes; 53 of 164 email
 * sign-ups since 10-15 never confirmed).
 *
 * The new link opens the app's own "Check your email" page with the token as
 * data: /signup-pending?token_hash=<hash>&type=signup. A GET only renders the
 * page; the token is spent by the person's tap on "Confirm my email", which
 * POSTs it (supabase.auth.verifyOtp). A scanner never taps.
 *
 * Zero imports on purpose: the auth email hook (Deno) and the app (Vite) both
 * load it, and a vitest reads it directly. Guard:
 * src/test/scannerSafeConfirmLinks.test.ts.
 */

/** The hidden switch (public.feature_switches.key) the new link ships behind. */
export const SCANNER_SAFE_CONFIRM_SWITCH = "scanner_safe_confirm_links";

/** Where the link opens: the page every unconfirmed account already lands on. */
export const CONFIRM_LINK_PATH = "/signup-pending";

/** The token kinds the page will spend. signup: the first email; magiclink: an admin-minted link. */
const CONFIRM_LINK_TYPES = ["signup", "magiclink"] as const;
export type ConfirmLinkType = (typeof CONFIRM_LINK_TYPES)[number];

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Q2496: the job a guest came for, from the sign-up's redirect_to
 * (`<app>/signup-pending?job=<id>`). Only a job id on the confirm page's own
 * path, so the link can never point anywhere else. Null when there is none.
 */
export function confirmLinkJobFromRedirect(redirectTo: unknown): string | null {
  if (typeof redirectTo !== "string" || !redirectTo) return null;
  try {
    const url = new URL(redirectTo);
    const job = url.searchParams.get("job") ?? "";
    return url.pathname === CONFIRM_LINK_PATH && JOB_ID.test(job) ? job.toLowerCase() : null;
  } catch {
    return null; // not a URL: no job
  }
}

/**
 * 11-07 (the Q2496 pattern for Declutter): the Declutter item a guest came for, from the sign-up's redirect_to
 * (`<app>/signup-pending?item=<id>`). Only a uuid, only on the confirm page's own path. Null when there is none.
 */
export function confirmLinkItemFromRedirect(redirectTo: unknown): string | null {
  if (typeof redirectTo !== "string" || !redirectTo) return null;
  try {
    const url = new URL(redirectTo);
    const item = url.searchParams.get("item") ?? "";
    return url.pathname === CONFIRM_LINK_PATH && JOB_ID.test(item) ? item.toLowerCase() : null;
  } catch {
    return null; // not a URL: no item
  }
}

/** 11-07: the Declutter item id the confirm link carries (`?item=`), or null. */
export function confirmLinkItem(search: string): string | null {
  const item = new URLSearchParams(search.replace(/^\?/, "")).get("item") ?? "";
  return JOB_ID.test(item) ? item.toLowerCase() : null;
}

/**
 * FTU-1572: true when the sign-up started in the iOS/Android app (`?from=app` on the sign-up's redirect_to, set by
 * getSignupConfirmRedirect). Only on the confirm page's own path, the same rule as the job and item.
 */
export function confirmLinkFromAppRedirect(redirectTo: unknown): boolean {
  if (typeof redirectTo !== "string" || !redirectTo) return false;
  try {
    const url = new URL(redirectTo);
    return url.pathname === CONFIRM_LINK_PATH && url.searchParams.get("from") === "app";
  } catch {
    return false; // not a URL: not from the app
  }
}

/** FTU-1572: the confirm link says the sign-up started in the app (`?from=app`). */
export function confirmLinkFromApp(search: string): boolean {
  return new URLSearchParams(search.replace(/^\?/, "")).get("from") === "app";
}

/** Q2496: the job id the confirm link carries (`?job=`), or null. */
export function confirmLinkJob(search: string): string | null {
  const job = new URLSearchParams(search.replace(/^\?/, "")).get("job") ?? "";
  return JOB_ID.test(job) ? job.toLowerCase() : null;
}

/**
 * The link for an email: the token travels as data and is spent only by a tap.
 * Q2496: the job a guest came for rides along, so a sign-up finished in another
 * browser (the email opened in Safari, not the in-app browser) still lands on it.
 */
export function confirmLinkUrl(appUrl: string, tokenHash: string, type: ConfirmLinkType, jobId: string | null = null,
  itemId: string | null = null): string {
  const url = new URL(CONFIRM_LINK_PATH, appUrl);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", type);
  if (jobId && JOB_ID.test(jobId)) url.searchParams.set("job", jobId);
  // 11-07: the Declutter item a guest came for (a shared Facebook post opens Facebook's own browser; the email opens
  // in Safari or Chrome, where the stored ?redirect= is not).
  if (itemId && JOB_ID.test(itemId)) url.searchParams.set("item", itemId);
  return url.toString();
}

/** FTU-0017: where the scanner-safe password-reset link opens (src/pages/auth/ResetPassword.tsx claims it on tap). */
export const RESET_LINK_PATH = "/reset-password";

/** FTU-0017: the scanner-safe reset link: the app's reset page with the token as data, spent only by the member's tap. */
export function resetLinkUrl(appUrl: string, tokenHash: string): string {
  const url = new URL(RESET_LINK_PATH, appUrl);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", "recovery");
  return url.toString();
}

/** FTU-1572: the confirm link of a sign-up made in the app says so, so the page (opened in Safari) sends the person back. */
export function withConfirmLinkFromApp(link: string, fromApp: boolean): string {
  if (!fromApp) return link;
  const url = new URL(link);
  url.searchParams.set("from", "app");
  return url.toString();
}

/**
 * FTU-0141 (first-time audit 12-03): a guest's job post or Declutter listing is kept only in the browser it was typed
 * in. The usual path opens the confirm email in another browser (Facebook's own browser, then Safari or Gmail), which
 * landed on /home and never mentioned the post. The sign-up's redirect_to says which (`?resume=post|sell`, set by
 * getSignupConfirmRedirect), the link carries it, and the page opens the resume screen, which says where the post is
 * when this browser does not have it.
 */
export const CONFIRM_LINK_RESUME_PATHS = { post: "/post-job?resume=draft", sell: "/declutter/sell?resume=draft" } as const;
export type ConfirmLinkResume = keyof typeof CONFIRM_LINK_RESUME_PATHS;

function asResume(v: string | null): ConfirmLinkResume | null {
  return v === "post" || v === "sell" ? v : null;
}

/** FTU-0141: the resume kind on the sign-up's redirect_to, only on the confirm page's own path. */
export function confirmLinkResumeFromRedirect(redirectTo: unknown): ConfirmLinkResume | null {
  if (typeof redirectTo !== "string" || !redirectTo) return null;
  try {
    const url = new URL(redirectTo);
    return url.pathname === CONFIRM_LINK_PATH ? asResume(url.searchParams.get("resume")) : null;
  } catch {
    return null; // not a URL: nothing to resume
  }
}

/** FTU-0141: the resume kind the confirm link carries (`?resume=`), or null. */
export function confirmLinkResume(search: string): ConfirmLinkResume | null {
  return asResume(new URLSearchParams(search.replace(/^\?/, "")).get("resume"));
}

/** FTU-0141: the confirm link names the guest post or listing to resume. */
export function withConfirmLinkResume(link: string, resume: ConfirmLinkResume | null): string {
  if (!resume) return link;
  const url = new URL(link);
  url.searchParams.set("resume", resume);
  return url.toString();
}

/** What the page was opened with. */
export type ConfirmLinkState =
  | { kind: "none" }
  | { kind: "token"; tokenHash: string; type: ConfirmLinkType }
  /** GoTrue sent the person back with an expired or already-used link (the old GET link). */
  | { kind: "expired" };

/**
 * Read the page's own URL. `search` and `hash` as location gives them
 * ("?a=b", "#c=d"). GoTrue reports a failed verify in BOTH the query and the
 * fragment (error=access_denied, error_code=otp_expired).
 */
export function readConfirmLink(search: string, hash: string): ConfirmLinkState {
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const tokenHash = q.get("token_hash")?.trim() ?? "";
  const type = q.get("type") ?? "";
  if (tokenHash && /^[A-Za-z0-9_-]{8,200}$/.test(tokenHash) && (CONFIRM_LINK_TYPES as readonly string[]).includes(type)) {
    return { kind: "token", tokenHash, type: type as ConfirmLinkType };
  }
  const code = q.get("error_code") ?? h.get("error_code") ?? "";
  const err = q.get("error") ?? h.get("error") ?? "";
  if (code === "otp_expired" || code === "otp_disabled" || err === "access_denied") return { kind: "expired" };
  return { kind: "none" };
}

/** True when verifyOtp refused the token because it was spent or ran out (not a network fault). */
export function isSpentOrExpired(error: { code?: string; message?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "otp_expired" || error.code === "flow_state_expired") return true;
  const m = (error.message ?? "").toLowerCase();
  return /expired|invalid|not found|already been used/.test(m) || error.status === 403;
}
