// What a person is told when `complete-signup` fails.
//
// This runs at the single worst moment in the funnel. `supabase.auth.signUp`
// has already returned, so the auth account EXISTS and cannot be un-made by
// retrying; the profile behind it does not. Every sentence here therefore has
// two jobs: say that the account is real, and say the one thing that gets the
// person the rest of the way (log in — which is exactly what the edge function
// itself says on the paths where it has an opinion).
//
// WHAT WAS THERE BEFORE
//   if (fnError) throw new Error(fnError.message || "We couldn't save your signup details.");
//
// `fnError.message` is NEVER empty and never ours: supabase-js sets it to one
// of three fixed strings and puts our actual response body somewhere else
// entirely. So the `||` never reached the human copy — the same "reads like a
// safety net, is the opposite" shape userFacingError's docstring describes —
// and the person got a transport wrapper. Suppressing that wrapper (ed372fab5)
// stopped the leak but left the other half: complete-signup answers 4xx/5xx
// with sentences it wrote for a human ("Signup completion window expired.
// Please log in to finish your profile.", "You must be at least 18 years old
// to use Helpr.") and not one of them has ever been shown, because invoke
// hands back the wrapper and drops the body into `error.context`.
//
// So this classifies rather than echoes, and on the one shape that CARRIES our
// copy it goes and gets it.

import { userFacingError } from "@/lib/userFacingError";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";

/**
 * The account is made; something after it was not. Used for every failure we
 * cannot say anything more specific about.
 */
export const SIGNUP_SAVED_ACCOUNT_ONLY =
  "Your account is created, but some of your details didn’t save. Confirm your email, then log in to finish.";

/**
 * Same situation, plus the one cause the person can act on themselves.
 */
export const SIGNUP_SAVED_ACCOUNT_ONLY_OFFLINE =
  "Your account is created, but the connection dropped and some of your details didn’t save. Confirm your email, then log in to finish.";

/** The two lines above in the reader's language. */
const savedAccountLines = () => ({
  savedOnly: wordInLang("fd.signup.savedOnly", SIGNUP_SAVED_ACCOUNT_ONLY),
  offline: wordInLang("fd.signup.savedOnlyOffline", SIGNUP_SAVED_ACCOUNT_ONLY_OFFLINE),
});

/** HSU-12: these lines already say the account is created and what to do, so Signup adds nothing after them. */
export const saysAccountExists = (copy: string): boolean => Object.values(savedAccountLines()).includes(copy);

/** Duck-typed `FunctionsHttpError.context`: the unread `Response`. */
type ErrorBodyCarrier = { context?: { json?: () => unknown } };

/**
 * Pull the `error` sentence out of a non-2xx response body, or null.
 *
 * `invoke` throws before reading the body, so it is still there to be read.
 * Everything here is best-effort — a body that is missing, is not JSON, or
 * carries no string `error` is not worth a second failure on top of the first.
 */
async function bodyMessage(err: unknown): Promise<string | null> {
  const json = (err as ErrorBodyCarrier | null)?.context?.json;
  if (typeof json !== "function") return null;
  try {
    const body = await json.call((err as ErrorBodyCarrier).context);
    const message = (body as { error?: unknown } | null)?.error;
    return typeof message === "string" && message.trim() ? message.trim() : null;
  } catch {
    // Silent by design: this is a best-effort attempt to read a nicer message
    // out of an error body that may not be JSON at all. `null` sends the
    // caller to its generic copy — we are already on a failure path, and
    // failing to prettify it is not a second failure worth reporting.
    return null;
  }
}

/** The answers isSignupAlreadyFinished, isSignupResumedOldAccount and isSignupUnknownAccount read below. */
const STEERING = /^(Profile already completed\b|Signup completion window expired\b|Invalid user$)/;

/**
 * The sentence to show for an error returned by
 * `supabase.functions.invoke("complete-signup")`.
 *
 * Classified by `err.name` rather than `instanceof`: the name is set in the
 * FunctionsError constructor and survives bundling, and it lets this be tested
 * with plain objects. `invoke` can produce these three and nothing else, so the
 * default arm is unreachable in practice — it still refuses to echo, because a
 * shape we cannot name is the last shape whose text we should trust.
 */
export async function completeSignupErrorCopy(err: unknown): Promise<string> {
  const { savedOnly, offline } = savedAccountLines();
  const name = (err as { name?: unknown } | null)?.name;

  switch (name) {
    // The function answered, with a status we did not want. Our own sentence
    // is in the body — show it, filtered, so a 500's stack or a gateway's HTML
    // cannot ride in on the same path.
    case "FunctionsHttpError": {
      const message = await bodyMessage(err);
      // The three answers Signup acts on are matched by their English, whatever the language.
      if (message && STEERING.test(message)) return message;
      // Every other sentence the function writes is English only: a Spanish reader gets our own line.
      return message && getLang() !== "es" ? userFacingError(message, savedOnly) : savedOnly;
    }

    // The fetch never landed: offline, DNS, TLS, abort. The only one of the
    // three the person can do anything about, so it gets the extra clause.
    case "FunctionsFetchError":
      return offline;

    // Supabase's relay failed in front of the function. Nothing to read and
    // nothing the person can do differently.
    case "FunctionsRelayError":
      return savedOnly;

    default:
      return savedOnly;
  }
}

/**
 * complete-signup's ONE answer that means "there is nothing left to finish":
 * the unauthenticated path found the profile already holding a bio
 * (supabase/functions/complete-signup/index.ts), and bio is written in the
 * same UPDATE as the rest of the profile row. It comes from a second submit
 * after the first one finished (Q1643: a guest in Facebook's in-app browser
 * resubmitted two minutes after their account was made and finished; Sentry
 * JAVASCRIPT-3J). That is not a failure to report or apologise for.
 *
 * NOT "Account already active": that fires whenever the account has signed in,
 * before the profile is read, so it does not prove the profile was ever
 * written (lh-silent-failure review). It stays a reported failure. Consent and
 * referral writes after the UPDATE are best-effort; if an earlier attempt died
 * between them, that attempt's own timeout or 5xx was already reported.
 * src/test/signupAlreadyFinishedIsNotAnError.test.ts classifies every
 * "already" sentence the function can send and fails on an unclassified one.
 */
export const SIGNUP_ALREADY_FINISHED = /^Profile already completed\b/;

export function isSignupAlreadyFinished(err: unknown): boolean {
  return err instanceof Error && SIGNUP_ALREADY_FINISHED.test(err.message);
}

/**
 * Q2514 (Sentry JAVASCRIPT-48, 7 error_logs rows 10-22..10-24, measured 11-03 read-only): complete-signup's
 * "Signup completion window expired. Please log in to finish your profile." comes from a person signing up AGAIN
 * with an email whose account they made hours or days before and had not confirmed. For every one of the 7 rows,
 * auth.users holds an account created 70 s to 9 days earlier whose confirmation_sent_at is 2-3 s before the error:
 * signUp resent the confirmation email and returned that account, and the unauthenticated completion refuses an
 * account older than 30 minutes (supabase/functions/complete-signup/index.ts). That refusal is the design, not
 * a failure: confirming and logging in lands on /complete-profile behind the consent gate (7 of the 8 accounts
 * the rows matched were confirmed and signed in afterwards). So it is not reported and Check your email
 * says what happened, kindly (signupPending/PendingNote.tsx).
 */
const SIGNUP_RESUMED_OLD_ACCOUNT = /^Signup completion window expired\b/;

export function isSignupResumedOldAccount(err: unknown): boolean {
  return err instanceof Error && SIGNUP_RESUMED_OLD_ACCOUNT.test(err.message);
}

/**
 * FTU-1680: complete-signup's 401 "Invalid user" (no such auth user). A sign-up with an email that already has a
 * confirmed account gets GoTrue's anti-enumeration answer: no error and a made-up user, whose id complete-signup cannot
 * find. Nothing was created and no email was sent, so it is never "Check your email" and never a raw toast: Signup
 * sends it to Log in, the same quiet path as "already registered" (noteSignupRedirect).
 */
const SIGNUP_UNKNOWN_ACCOUNT = /^Invalid user$/;

export function isSignupUnknownAccount(err: unknown): boolean {
  return err instanceof Error && SIGNUP_UNKNOWN_ACCOUNT.test(err.message.trim());
}
