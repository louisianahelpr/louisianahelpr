import { sessionKnown } from "@/lib/sessionKnown";

/**
 * Synchronous "is there probably a session?" probe — WITHOUT importing
 * Supabase.
 *
 * Why this exists: the marketing landing route (`/`) must redirect a
 * signed-in visitor into the app, but answering "is this visitor signed in?"
 * properly means `useCurrentUser()`, which drags `@supabase/supabase-js`
 * (~206 KiB raw / ~53 KiB gzipped) onto the landing page's critical path. That
 * cost is the whole reason `NativeRedirect` was split into its own lazy chunk
 * in the first place — a signed-OUT visitor, i.e. the entire audience the
 * landing page exists for, must never pay it.
 *
 * So the gate is two-stage. This probe answers cheaply and synchronously
 * ("there is no persisted token, this is definitely a guest — render the
 * landing page now, fetch nothing"), and only when it says *maybe* does the
 * real, Supabase-backed check load in its own chunk.
 *
 * It is deliberately a HINT, never an authorization decision:
 *   - false is trustworthy (no usable token → no session).
 *   - true is a maybe (the token may be expired, revoked, or for a signed-out
 *     account). Every `true` is re-checked by `useCurrentUser()` before
 *     anything actually happens.
 * Nothing is granted on the strength of this function — the only thing it
 * decides is whether to download a chunk and hold a paint for a beat.
 *
 * Supabase v2 persists under `sb-<projectRef>-auth-token`. We scan for the
 * shape rather than hardcoding the project ref, matching the existing readers
 * in src/lib/errorLogger.ts and src/lib/analytics.ts.
 */
export const hasPersistedAuthToken = (): boolean => readPersistedAuthToken() === true;

/**
 * The probe itself, with an unreadable store kept apart: true / false when the
 * store answered, null when reading it threw (private mode, hardened
 * browsers). hasPersistedAuthToken() treats null as "no token": the cost of
 * guessing wrong there is that a signed-in visitor sees the landing page
 * (annoying), whereas guessing "maybe" for everyone would put the Supabase
 * chunk back on every guest's LCP path (the regression this file exists to
 * avoid). definitelyGuest() does not: an unreadable store is not proof of a
 * guest (Q1673).
 */
/**
 * FTU-0061 (audit 12-25): what is stored must be able to be a session. A cut-off or emptied entry, or one with no
 * refresh token, can never sign anyone in, yet it counted as "maybe signed in", so its owner saw the outline of Home
 * before the landing page. Never judged by expires_at: an old session can often still be renewed. index.html's four
 * shell scripts test for the same refresh token (src/lib/persistedAuthToken.test.ts holds them to it).
 */
const COULD_BE_A_SESSION = /^\s*\{[\s\S]*"refresh_token"\s*:\s*"[^"]+[\s\S]*\}\s*$/;

export const readPersistedAuthToken = (): boolean | null => {
  try {
    if (typeof localStorage === "undefined") return false;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token") && COULD_BE_A_SESSION.test(localStorage.getItem(key) ?? "")) return true;
    }
    return false;
  } catch {
    // Unreadable: say so, and let each caller decide what that means.
    return null;
  }
};

/**
 * Remove the persisted Supabase session by hand.
 *
 * ONLY for the case where `supabase.auth.signOut()` has already failed and
 * leaving the token in place would be worse than any inconsistency this
 * causes: after an account is DELETED, a surviving token is what bounces the
 * person straight back into `/home` on a profile that no longer exists.
 * Normal sign-out goes through `signOutWithPushCleanup()`; this is the floor
 * under it, not an alternative to it.
 *
 * Same shape-scan as the probe above rather than a hardcoded project ref, and
 * the same tolerance for a storage that throws.
 */
export const clearPersistedAuthToken = (): void => {
  try {
    if (typeof localStorage === "undefined") return;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) keys.push(key);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* unreadable store — nothing to remove, and nothing we can do about it */
  }
};

/**
 * "No session, for certain" — the guest fast path. The probe's false is
 * trustworthy only once the stored session is readable: in the app, before the
 * Keychain restore lands, an evicted localStorage reads empty for a signed-in
 * person (Q1463), and a store that throws says nothing at all (Q1673; before
 * Q1463 DashboardGuest took its async path then). Either way this says "not
 * certain" and the caller takes its async path (getSession() waits for the
 * restore and reads the session supabase-js holds).
 */
export const definitelyGuest = (): boolean => sessionKnown() && readPersistedAuthToken() === false;
