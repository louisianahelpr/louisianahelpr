/**
 * Two-step sign-in, on every page (SEC-05, audit 12-25).
 *
 * A member with two-step on gives a password first, and then a 6-digit code. Between the two their session is real but
 * unfinished ("aal1" with a verified factor). Only the Log in page used to ask for the code, so opening any other page
 * skipped it. Now TwoStepGate (src/components/TwoStepGate.tsx) sends an unfinished session to the code step from every
 * page. Edge functions, files and live updates refuse it too (getUserTwoStep, 20261226052632); the rest of the API does so
 * only once public.api_pre_request is switched on (docs/runbooks/two-step-switch.md).
 *
 * No imports: this module is on the boot path. Guard: src/lib/twoStep.test.ts, src/test/accountSecurity1225.test.ts.
 */
const TWO_STEP_REQUIRED = "two_step_required";
const RECHECK_EVERY_MS = 60_000;

type SessionLike = { access_token?: string; user?: { factors?: { status?: string }[] | null } | null } | null | undefined;

function tokenLevel(token: string | undefined): unknown {
  const part = token?.split(".")[1];
  if (!part) return null;
  try {
    return (JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as { aal?: unknown }).aal ?? null;
  } catch {
    // A token we cannot read has not shown it gave the code: the caller asks for it.
    return null;
  }
}

/** Does this session still owe its code? False for everyone who never turned two-step on. */
export function owesTwoStep(session: SessionLike): boolean {
  if (!session?.user?.factors?.some((f) => f.status === "verified")) return false;
  return tokenLevel(session.access_token) !== "aal2";
}

/** The server's refusal, as supabase-js hands it back. */
export const isTwoStepRequired = (err: unknown): boolean =>
  !!err && typeof err === "object" && (err as { message?: unknown }).message === TWO_STEP_REQUIRED;

/** Pages an unfinished session may stay on: the code step itself, and the reset form, which asks for the code too. */
const CODE_PAGES = new Set(["/login", "/reset-password"]);

/** Where an unfinished session goes from this page, or null when it may stay. */
export function twoStepRedirect(pathname: string, search: string): string | null {
  if (CODE_PAGES.has(pathname.replace(/\/+$/, "") || "/")) return null;
  const from = pathname + search;
  return from === "/" ? "/login" : `/login?redirect=${encodeURIComponent(from)}`;
}

let lastRecheckAt = -Infinity;
let knownOwed = false;

/** useAuthReady says whether this page already knows the code is owed: the code step is up, so nothing to re-read. */
export function noteTwoStepOwed(owed: boolean): void {
  knownOwed = owed;
}

/** Test-only. */
export function __resetTwoStepForTests(): void {
  lastRecheckAt = -Infinity;
  knownOwed = false;
}

/**
 * Two-step turned on from another device: this one still holds the older sign-in, so its stored member shows no factor
 * and the server refuses everything. On such a refusal the session is read again (`recheck`), which either ends it or
 * brings the factor, and TwoStepGate takes it from there. At most once a minute.
 */
export function twoStepFetch(fetchImpl: typeof fetch, recheck: () => void): typeof fetch {
  return async (input, init) => {
    const res = await fetchImpl(input, init);
    if (res.status !== 403 || knownOwed || Date.now() - lastRecheckAt < RECHECK_EVERY_MS) return res;
    let refused = false;
    try {
      refused = isTwoStepRequired(await res.clone().json());
    } catch {
      // Not JSON: not this refusal (PostgREST answers JSON).
    }
    if (refused) {
      lastRecheckAt = Date.now();
      recheck();
    }
    return res;
  };
}
