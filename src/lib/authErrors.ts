// Maps raw Supabase auth error messages to warm, user-facing copy so we
// never leak internal phrasing (e.g. "Invalid login credentials") into a
// toast. Falls back to a generic line for anything unrecognised.
//
// Walk 12-1 #21: every line reads Spanish in Spanish (wordInLang: the English below for an English reader or before the
// Spanish dictionary arrives; esFrontDoor.ts `fd.auth.*`, plus es.ts login.confirmEmailFirst / forgot.tooMany). The
// exported constants stay the English, for the English reader and the tests that compare against them.
import { wordInLang as wl } from "@/lib/i18n/inLang";

/**
 * The recognised copy for a Supabase auth error, or `null` when the message
 * is not one we know.
 *
 * Split out from `friendlyAuthError` because the generic fallback is
 * LOGIN-flavoured ("Couldn't sign you in…") and is wrong on other surfaces.
 * Signup needs the same vocabulary with its own fallback, so it asks this
 * and supplies its own last line — see Signup.tsx's catch.
 *
 * Returning null rather than a fallback also lets a caller distinguish
 * "this is an auth error I can phrase" from "this is something else
 * entirely", which is what stopped GoTrue's raw strings reaching the
 * signup wall: they are short lowercase prose, so `userFacingError`'s
 * machine-shape filter trusts them and passes them through verbatim.
 */
/** F259f (audit 11-10): Login offers "Send the email again" beside this one message, instead of Forgot password. */
// Area 11 L13 (11-18): the same sentence as Login's own unconfirmed toast (enScreens login.confirmEmailFirst): one message, not two.
export const EMAIL_NOT_CONFIRMED_MESSAGE = "Confirm your email first. The link is in your inbox.";

/** Area 11 L13 (11-18): ONE rate-limit sentence on every auth screen (login, sign-up resend, forgot password). */
export const AUTH_RATE_LIMIT_MESSAGE = "Too many attempts just now. Give it a moment and try again.";

/** The connection line for an auth screen, in the reader's language (the same English as CONNECTION_TROUBLE_COPY). */
export function authConnectionTrouble(): string {
  return wl("fd.auth.connection", "Connection trouble. Check your signal and try again.");
}

/**
 * Walk 12-1 #22: the request never reached GoTrue (offline, dropped, timed out). auth-js returns these as
 * AuthRetryableFetchError with status 0 (or a gateway 5xx); the message is the browser's own ("Failed to fetch",
 * WebKit "Load failed"). Nothing was sent, and saying so gives away nothing about whether an account exists.
 */
export function isAuthNetworkFailure(err: { name?: unknown; status?: unknown; message?: unknown } | null | undefined): boolean {
  if (!err) return false;
  if (err.name === "AuthRetryableFetchError") return true;
  if (err.status === 0) return true;
  const msg = typeof err.message === "string" ? err.message.toLowerCase() : "";
  return msg.includes("networkerror") || msg.includes("failed to fetch") || msg.includes("network request failed") || msg.includes("load failed");
}

export function recognizedAuthError(raw: string | undefined | null): string | null {
  const msg = (raw ?? "").toLowerCase();

  if (msg.includes("invalid login credentials")) {
    return wl("fd.auth.mismatch", "That email or password doesn’t match. Give it another try.");
  }
  if (msg.includes("email not confirmed")) {
    return wl("login.confirmEmailFirst", EMAIL_NOT_CONFIRMED_MESSAGE);
  }
  if (msg.includes("rate") && msg.includes("limit")) {
    return wl("forgot.tooMany", AUTH_RATE_LIMIT_MESSAGE);
  }
  // GoTrue's per-address email throttle. It is the same situation as the rate
  // limit above and it is far more common, but it is worded as a sentence that
  // shares not one word with it — "For security purposes, you can only request
  // this after 47 seconds." — so it went straight to the toast. It reads as a
  // security accusation, and "for security purposes" is the backend's
  // vocabulary, not ours.
  if (msg.includes("for security purposes")) {
    return wl("forgot.tooMany", AUTH_RATE_LIMIT_MESSAGE);
  }
  // GoTrue's refusal when Turnstile is on and the token is missing, expired or
  // already spent (Q1314): "captcha protection: request disallowed
  // (timeout-or-duplicate)", "... (invalid-input-response)", "no captcha_token
  // found in request". Checked BEFORE the network branch, because the first
  // one contains "timeout" and would otherwise read as "Connection trouble".
  // Not the user's fault and not a wrong password: ask them to finish it.
  if (msg.includes("captcha")) {
    return wl("fd.auth.captcha", "The security check didn’t finish. Give it a second and try again.");
  }
  if (msg.includes("network") || msg.includes("fetch") || msg.includes("timeout") || msg.includes("timed out")) {
    return authConnectionTrouble();
  }
  // The SAME failure as the line above, on the platform this app actually
  // ships on. A rejected fetch surfaces as `AuthRetryableFetchError(<the
  // TypeError's message>)`, and that message is the browser's, not Supabase's:
  // Chromium says "Failed to fetch" (caught above), WebKit says "Load failed"
  // and Firefox "NetworkError when attempting to fetch resource". So an offline
  // signup or login was handled on every machine we test on and showed "Load
  // failed" inside the WKWebView we ship — the Chromium-cannot-see-WebKit gap
  // CLAUDE.md describes, arriving as copy rather than as layout.
  if (msg.includes("load failed") || msg.includes("networkerror")) {
    return authConnectionTrouble();
  }
  if (msg.includes("user already registered") || msg.includes("already registered")) {
    return wl("fd.auth.exists", "An account already uses that email. Try logging in instead.");
  }

  return null;
}

/**
 * Signup-confusion 11-19: GoTrue's "these credentials match no account" refusal (code `invalid_credentials`, message
 * "Invalid login credentials"). It is the SAME answer for an unknown email and a wrong password, so Login can offer
 * Create account beside it without revealing whether the address is registered.
 */
export function isInvalidCredentials(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "invalid_credentials" || (err.message ?? "").toLowerCase().includes("invalid login credentials");
}

/** FTU-0007: GoTrue's "Email not confirmed" refusal (code email_not_confirmed). Not a wrong password, so Login never
 *  counts it toward the lockout. */
export function isEmailNotConfirmedError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "email_not_confirmed" || (err.message ?? "").toLowerCase().includes("email not confirmed");
}

export function friendlyAuthError(raw: string | undefined | null): string {
  return recognizedAuthError(raw) ?? wl("fd.auth.signInFailed", "Couldn’t log you in. Give it another try.");
}

/**
 * The same vocabulary, with a fallback that fits a surface where NOTHING was
 * being signed in.
 *
 * `friendlyAuthError`'s fallback is "Couldn't sign you in — give it another
 * try?", and /reset-password used it. So when GoTrue answered
 * `PUT /auth/v1/user` with 422 `weak_password` — an error about the password
 * the user had just typed — the screen said the sign-in had failed. It had
 * not: opening the recovery link IS the sign-in, and it had already succeeded
 * (`last_sign_in_at` moved). External QA read that as an unrelated toast
 * appearing on its own, which is precisely what it looked like, and the real
 * reason for the refusal was never shown at all.
 *
 * Weak-password rejections are handled by the CALLER rather than here, because
 * the caller can say which rule is missing (`passwordProblem`) where this
 * function only has a string. `resetPasswordError` is the last line for
 * everything else.
 */
export function resetPasswordError(raw: string | undefined | null): string {
  return recognizedAuthError(raw) ?? wl("fd.auth.resetFailed", "Couldn’t update your password. Give it another try.");
}

/**
 * Restate GoTrue's weak-password message in this app's voice, WITHOUT losing
 * what it said.
 *
 * The raw string is a configuration dump — "Password should be at least 12
 * characters. Password should contain at least one character of each:
 * abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789,
 * !@#$%^&*()_+-=[]{};'\:\"|<>?,./`~." — four lines of alphabet in a form
 * field. This is only ever reached when the client's own rule list and the
 * project policy have drifted apart (normally `passwordProblem` answers
 * first), and the whole point of reaching it is that we do NOT know which rule
 * is missing, so the requirement has to be reproduced faithfully rather than
 * summarised away.
 *
 * Anything this does not recognise is returned verbatim. A vague sentence on
 * the account-recovery path is a locked-out user.
 */
export function describeWeakPassword(raw: string | undefined | null): string {
  const msg = raw ?? "";
  const parts: string[] = [];
  const length = /at least (\d+) characters/i.exec(msg);
  if (length) parts.push(wl("fd.auth.pwLength", `at least ${length[1]} characters`, { n: length[1] }));
  if (/one character of each/i.test(msg)) {
    parts.push(wl("fd.auth.pwMix", "an uppercase letter, a lowercase letter, a number and a symbol"));
  }
  if (parts.length === 0) return msg;
  const joined = parts.join(wl("fd.auth.pwPlus", ", plus "));
  return wl("fd.auth.pwNeeds", `Your password needs ${joined}.`, { parts: joined });
}

/**
 * True when Supabase refused a password as too weak.
 *
 * Matched on `code`/`name` first — `AuthWeakPasswordError` (auth-js
 * `lib/errors.ts`) is thrown with `code: "weak_password"` for any 422 the API
 * tags that way — and on the message only as a fallback, so a future GoTrue
 * that drops the code still lands here rather than in the generic bucket.
 */
export function isWeakPasswordError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; name?: unknown; message?: unknown };
  if (e.code === "weak_password" || e.code === "same_password") return true;
  if (e.name === "AuthWeakPasswordError") return true;
  return typeof e.message === "string" && /password (?:is too weak|should )/i.test(e.message);
}

/**
 * The words under the sign-up password field for a server weak_password refusal (AUD31-53). GoTrue's `reasons`
 * name the rule: "pwned" is a password seen in a data breach (the client's own HIBP check fails open, so the server
 * can still refuse one); anything else is restated by describeWeakPassword.
 */
export function weakPasswordWords(error: unknown): string {
  const e = (error ?? {}) as { reasons?: unknown; message?: unknown };
  const reasons = Array.isArray(e.reasons) ? e.reasons : [];
  // HSU-12: GoTrue's "New password should be different from the old password." was shown as it came, in English.
  if ((error as { code?: unknown } | null)?.code === "same_password" || /different from the old password/i.test(String(e.message ?? ""))) {
    return wl("fd.auth.samePassword", "That’s already your password. Pick a new one, or log in with it.");
  }
  if (reasons.includes("pwned")) return wl("fd.auth.pwned", "That password has shown up in a data breach. Pick a different one.");
  return describeWeakPassword(typeof e.message === "string" ? e.message : "") || wl("fd.auth.stronger", "Pick a stronger password.");
}
