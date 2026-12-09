import { safeStorage, trackKey } from "@/lib/safeStorage";
import { safeInternalRedirect } from "@/lib/authRedirects";
import { enCore } from "@/lib/i18n/enCore";
import { t } from "@/lib/i18n/language";
import { SAVE_ITEM_REASON } from "@/lib/declutter/guestSave";

/**
 * "The job I tapped before you asked me to sign up."
 *
 * Both guest browse feeds wall a card tap behind signup — `/browse`
 * (DashboardGuest, the native guest feed) and `/jobs` (the web one). Both pass
 * `?job=<id>` along to `/signup`, and both used to describe that param as the
 * thing that "bounces them back to the job they were actually interested in".
 * Nothing implemented it: Signup.tsx read `type`, `invite` and `ref` and never
 * `job`, so the visitor created an account and landed on a bare dashboard with
 * no trace of the job that motivated them. This module is that missing piece.
 *
 * Why storage and not just the URL: signup does not end at signup. It ends at
 * `/signup-pending`, and the visitor then leaves the app entirely to click a
 * verification link in their email — on native, often after the process has
 * been killed. A query param cannot survive that round-trip. A tracked
 * safeStorage key can: `trackKey` mirrors it into Capacitor Preferences, so it
 * outlives both a reload and an app restart.
 *
 * Consumed at THREE points. Two are "the moment a session first exists" —
 * Login's post-sign-in redirect and Signup's already-authenticated bounce.
 * The third is not: SignupPending spends the stored `?redirect=` target when
 * an ALREADY signed-in account's email confirmation lands (it was
 * AccountPending until Q193 deleted that screen). That consumer was added
 * later, and this said "exactly two points" until 2026-09-10. Reading is destructive (`takeJobIntent`) so a
 * stale intent can never hijack a later, unrelated sign-in.
 */
const KEY = "helpr.jobIntent";

// Mirror to durable Preferences — the whole point is surviving the email
// round-trip, which on native can include the app being terminated.
trackKey(KEY);

/** Remember the job a logged-out visitor tapped, before sending them to signup. */
export function rememberJobIntent(jobId: string): void {
  if (!jobId) return;
  safeStorage.setItem(KEY, jobId);
}

/**
 * Read and clear the pending job intent. Destructive on purpose: an intent is
 * good for the next sign-in only. Leaving it behind would mean a visitor who
 * abandoned signup in March gets yanked into that job's apply sheet in May.
 */
function takeJobIntent(): string | null {
  const id = safeStorage.getItem(KEY);
  if (id) safeStorage.removeItem(KEY);
  return id || null;
}

/**
 * The post-authentication destination, honoring a pending job intent.
 *
 * Returns `fallback` when there is no intent. When there is one, returns the
 * dashboard with the job's apply sheet open — the same target JobDetail.tsx
 * sends signed-in visitors to, so a guest who tapped a job and a member who
 * opened a shared link converge on one screen.
 *
 * Note this still lands on the home dashboard, which is what Login's
 * `postLoginDest` comment requires ("log in → home"); the job rides in as a
 * param rather than replacing the destination.
 */
/** Q2496: the pending job intent, NOT cleared (Signup puts it in the confirm link). */
export function peekJobIntent(): string | null {
  return safeStorage.getItem(KEY) || null;
}

export function postAuthDestination(fallback = "/home", linkJobId: string | null = null, linkItemId: string | null = null): string {
  // A full destination path (`?redirect=`) is more specific than a bare job
  // id, so it wins. Both reads are destructive, so a session only ever spends
  // one of them and neither can fire again on an unrelated later sign-in.
  const path = takeSignupRedirect();
  const id = takeJobIntent();
  if (path) return path;
  // Q2496: no intent in THIS browser (the email opened elsewhere): the job the
  // confirm link carried.
  const job = id ?? linkJobId;
  if (job) return `/home?quickApply=${encodeURIComponent(job)}`;
  // 11-07: else the Declutter item the confirm link carried (a uuid only, checked again here).
  return linkItemId && ITEM_UUID.test(linkItemId) ? `/declutter/item/${linkItemId.toLowerCase()}` : fallback;
}

const ITEM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 11-07: the Declutter item this browser's pending `?redirect=` names (`/declutter/item/<uuid>`), NOT cleared, so
 * Signup and the resend can put it in the confirm link (getSignupConfirmRedirect). Null for any other redirect.
 */
export function peekSignupRedirectItem(): string | null {
  const safe = safeInternalRedirect(safeStorage.getItem(REDIRECT_KEY));
  if (!safe) return null;
  const m = /^\/declutter\/item\/([^/?#]+)/.exec(new URL(safe, "https://x.invalid").pathname);
  return m && ITEM_UUID.test(m[1]) ? m[1].toLowerCase() : null;
}

/**
 * FTU-0140: the job this browser's pending `?redirect=` names (`/jobs/<uuid>`), NOT cleared. Every guest job sign-up
 * goes to /signup?redirect=/jobs/<id> (never ?job=), so without this the confirm link carried no job and a link opened
 * in another browser (Facebook's in-app browser to Safari) lost it. Null for any other redirect.
 */
export function peekSignupRedirectJob(): string | null {
  const safe = safeInternalRedirect(safeStorage.getItem(REDIRECT_KEY));
  if (!safe) return null;
  const job = /^\/jobs\/([0-9a-f-]{36})$/i.exec(new URL(safe, "https://x.invalid").pathname)?.[1];
  return job && ITEM_UUID.test(job) ? job.toLowerCase() : null; // a uuid only, as the email hook checks
}

/**
 * The same idea as the job intent above, one level more general: the exact
 * in-app path the visitor was trying to reach when the signup wall stopped
 * them (`/signup?redirect=/jobs/<id>`).
 *
 * SECURITY: the value arrives from the query string, so it is attacker
 * controllable — a crafted `/signup?redirect=https://evil.com` link is a
 * classic open redirect. It is run through `safeInternalRedirect` TWICE:
 * once here before it is ever written to storage, and again in
 * `takeSignupRedirect` before anything navigates to it. Validating on read as
 * well as on write means a value planted directly into localStorage (or left
 * behind by an older, laxer build) still cannot bounce a user off-site.
 */
const REDIRECT_KEY = "helpr.signupRedirect";
trackKey(REDIRECT_KEY);

/** Remember where a logged-out visitor was headed, before sending them to signup. */
export function rememberSignupRedirect(raw: string | null | undefined): void {
  const safe = safeInternalRedirect(raw);
  if (!safe) return; // off-site / malformed → fall back to the normal landing
  safeStorage.setItem(REDIRECT_KEY, safe);
}

/**
 * The pending redirect, RE-validated and NOT cleared (FTU-0141: src/lib/signupResume.ts reads it). The resume
 * check lives there, not here: this module is on every page's boot (app-shared), and importing confirmLink here put
 * that whole module on boot too (Q178 critical-path budget, land #5149).
 */
export function peekSignupRedirect(): string | null {
  return safeInternalRedirect(safeStorage.getItem(REDIRECT_KEY));
}

/** Read, clear, and RE-validate the pending redirect. Destructive on purpose. */
export function takeSignupRedirect(): string | null {
  const raw = safeStorage.getItem(REDIRECT_KEY);
  if (raw !== null) safeStorage.removeItem(REDIRECT_KEY);
  return safeInternalRedirect(raw);
}

/** Build the `/signup` URL that carries a visitor's intended destination. */
export function signupUrlFor(path?: string | null): string {
  const safe = safeInternalRedirect(path);
  return safe ? `/signup?redirect=${encodeURIComponent(safe)}` : "/signup";
}

/** F268a (audit 11-10): "Log in" from the guest job preview comes back to this job after sign-in. Lives here, not in
 *  GuestJobPreview.tsx, so guest /browse can name it without loading the dialog (Q2705, 11-17). */
export const guestLogInUrl = (jobId: string) => `/login?redirect=${encodeURIComponent(`/jobs/${jobId}`)}&reason=apply`;

/** FTU-0145: the `/login` URL for Sign up's "Log in" tab. A job's own page keeps `reason=apply`, so Login says "Log in to
 *  apply for this job", never the private-job notice meant for hired or closed jobs. */
export function loginUrlFor(path?: string | null): string {
  const safe = safeInternalRedirect(path);
  if (!safe) return "/login";
  const apply = /^\/jobs\/[0-9a-f-]{36}(?:[?#]|$)/i.test(safe) ? "&reason=apply" : "";
  return `/login?redirect=${encodeURIComponent(safe)}${apply}`;
}

/**
 * FTU-0146: the page a guest is reading when it is one they would want back after Log in or Join (a job, an item, a
 * Helpr, a search, a half-filled post), as path + search; null on any other page. The header's Log in and Join carry it.
 */
export function guestReturnPath(pathname: string, search: string): string | null {
  const content =
    /^\/jobs\/[^/]+\/?$/.test(pathname) ||
    /^\/declutter\/item\/[^/]+/.test(pathname) ||
    (pathname === "/browse" && new URLSearchParams(search).has("job")) ||
    /^\/(?:helprs|search|post-job|declutter\/sell)(?:\/|$)/.test(pathname);
  return content ? pathname + search : null;
}

/** Signed-out "Notify Me When Work Lands" (Q1313): quick sign-up, back to the feed. */
// FTU-0149 (audit 12-03): back on /jobs with ?notify=1, the feed turns the alerts on (useNotifyFromSignup), so the
// subtitle's "Sign up to get notified" is true once they're in.
export const NOTIFY_SIGNUP_URL = `${signupUrlFor("/jobs?notify=1")}&reason=notify`;

/** The line Signup step 1 shows when the visitor arrived from that button. */
/** English, for tests and comparisons; the screen shows notifySignupSubtitle() in the member's language. */
export const NOTIFY_SIGNUP_SUBTITLE = enCore["signup.notifySubtitle"];

/** Signup's step-1 subtitle for a `reason` query value (undefined = none). */
export function notifySignupSubtitle(reason: string | null | undefined): string | undefined {
  return reason === "notify" ? t("signup.notifySubtitle") : undefined;
}

/** English, for tests: Signup's line for a guest who came from a Declutter item (AUD31-69). */
export const ITEM_SIGNUP_SUBTITLE = enCore["signup.itemSubtitle"];

/** Signup's ?reason= for a guest who pressed a Declutter card's heart (F052), and its line in English, for tests. */
export { SAVE_ITEM_REASON };
export const SAVE_ITEM_SIGNUP_SUBTITLE = enCore["signup.saveItemSubtitle"];

/**
 * Signup's step-1 subtitle: the notify line, or (AUD31-69, Guests on Declutter) for a guest who pressed Sign up on a
 * Declutter item, that they come back to it after; the item's panel promised it and Signup said nothing.
 */
export function signupSubtitle(reason: string | null | undefined, redirect: string | null | undefined): string | undefined {
  const notify = notifySignupSubtitle(reason);
  if (notify) return notify;
  // F052 (UI audit 11-09): a guest who pressed a Declutter card's heart.
  if (reason === SAVE_ITEM_REASON) return t("signup.saveItemSubtitle");
  // Owner 11-20 (ease batch): a guest who started a job post; it is kept on the device (src/lib/guestPostDraft.ts).
  if (reason === "post") return t("signup.postSubtitle");
  // Owner 11-21: a guest who filled a Declutter listing; it is kept on the device (src/lib/guestSellDraft.ts).
  if (reason === "sell") return t("signup.sellSubtitle");
  // FTU-1530: /become-a-helpr and /become-a-helper (vercel.json) say why they are here; after sign-up, /browse.
  if (reason === "work") return t("signup.workSubtitle");
  const safe = safeInternalRedirect(redirect);
  const path = safe ? new URL(safe, "https://x.invalid").pathname : "";
  if (path.startsWith("/declutter/item/")) return t("signup.itemSubtitle");
  // F218 (audit 11-10): "Sign up to apply" on a job sent a guest to sign-up with no word on why they were there.
  if (/^\/jobs\/[^/]+$/.test(path)) return t("signup.jobSubtitle");
  return undefined;
}


/**
 * "…and I wanted it SAVED, not just seen."
 *
 * The guest save hook (owner, 2026-08-24): a logged-out visitor tapping the
 * bookmark shouldn't dead-end — the tap is the strongest interest signal a
 * guest can give. Same storage rules as the job intent above (tracked key,
 * survives the verification round-trip, destructive read), consumed via
 * `takePendingSave` from the authed bounce targets — the reader is wired up
 * in `src/hooks/usePendingSaveConsumer.ts`. (There is no `consumePendingSave`;
 * this named one until 2026-09-10.)
 */
const SAVE_KEY = "helpr.pendingSaveJob";
trackKey(SAVE_KEY);

export function rememberPendingSave(jobId: string): void {
  if (!jobId) return;
  safeStorage.setItem(SAVE_KEY, jobId);
}

/** Read-and-clear the pending save. */
export function takePendingSave(): string | null {
  const v = safeStorage.getItem(SAVE_KEY);
  if (v) safeStorage.removeItem(SAVE_KEY);
  return v || null;
}
