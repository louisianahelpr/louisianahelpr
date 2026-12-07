// socialAuth — single source of truth for Apple + Google sign-in.
//
// Wraps @capgo/capacitor-social-login on native (iOS/Android) and falls
// back to supabase.auth.signInWithOAuth on web. Surfaces structured
// results so the UI can:
//   - distinguish "user cancelled" from a real failure (no scary toast)
//   - emit hapticError on cancel/error per the haptics design
//   - map the raw provider/Supabase message to friendly copy via
//     friendlyAuthError, instead of leaking "id_token invalid" verbatim
//
// The legacy `socialLogin.ts` thin shim re-exports these so the existing
// vitest suite (src/lib/socialLogin.test.ts) still covers the native path
// without any churn.
import { Capacitor } from "@capacitor/core";
import { loadModule, untilReload } from "@/lib/loadModule";
// PD-011: loaded on demand, never statically. A static import put the plugin
// (41 KB raw) in main.tsx's cold-start closure via nativeInit, on the web where
// it is dead weight. Destructure from the module, never await/return the plugin
// object itself (thenable assimilation, CLAUDE.md "Platform gotchas").
/**
 * Apple + Google sign-in ON (owner, 2026-10-09: sign-ups were stalling on the
 * two forms; "Google + Apple both"). Off for launch 2026-10-06 (Q1462). Both
 * together because App Store guideline 4.8 requires Sign in with Apple whenever
 * Google sign-in is offered; a Hide My Email sign-up still gets the
 * "I already have an account" link screen (Q446). Every entry point (Login,
 * Signup step 1, Profile > Security sign-in methods) reads this, and the live
 * auth config must match it (scripts/check-native-sign-in-config.mjs).
 * Guard: socialSignInOff.test.ts.
 */
export const SOCIAL_SIGN_IN_ENABLED = true;

const loadSocialLogin = () => loadModule(() => import("@capgo/capacitor-social-login"));
type SocialLoginPlugin = typeof import("@capgo/capacitor-social-login").SocialLogin;
import { supabase } from "@/integrations/supabase/client";
import { recognizedAuthError } from "@/lib/authErrors";
import { setLastAuthMethod } from "@/lib/lastAuthMethod";
import { getPublicOrigin } from "@/lib/authRedirects";
import { report } from "@/lib/errorLogger";
import { track, AhaEvent } from "@/lib/analytics";
import {
  clearOAuthPending,
  isExpectedSocialRefusal,
  markOAuthPending,
  parseAccountChoice,
  socialAuthErrorCopy,
  type AccountChoiceRef,
} from "@/lib/oauthRedirectError";

export type SocialProvider = "apple" | "google";

export type SocialSignInResult =
  | { kind: "success" }
  // Web OAuth always redirects the browser away from the page, so the
  // caller should keep the spinner up rather than navigate.
  | { kind: "redirecting" }
  | { kind: "cancelled" }
  // Q446: no account matched this Apple/Google identity and the server made
  // none. The caller must ask "I already have an account" / "I'm new here"
  // (AccountChoiceDialog) before anything is created.
  | { kind: "choose"; choice: AccountChoice }
  // errorCode: Apple's ASAuthorizationError code ("apple_1000"), when the failure carried one.
  | { kind: "error"; message: string; errorCode?: string };

/**
 * A pending one-account choice. `provider` is null only when a web refusal
 * came back without its pending marker; `idToken` is set on native, where the
 * same token is replayed after "I'm new here" instead of reopening the sheet.
 */
export type AccountChoice = AccountChoiceRef & {
  provider: SocialProvider | null;
  idToken?: string;
  /** Q1791: iOS Apple only, the one-time code apple-token-store exchanges once the account exists. */
  appleCode?: string | null;
  /** App Store 4 (11-11): the name Apple handed over on this sign-in, saved once the account exists. */
  appleName?: string | null;
  /** FTU-0004: the tap started on the Create account form, so the new account is made with no question. */
  intent?: "signup";
};

/** Thrown inside the native path; never escapes signInWithProvider. */
class AccountChoiceRequired extends Error {
  constructor(readonly choice: AccountChoice) {
    super("account choice required");
  }
}

// Initialize the native plugin once. Idempotent so dev hot-reload doesn't
// re-init. Safe to call on web — no-ops there.
let initialized = false;
export async function initSocialLogin(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (initialized) return;
  const { SocialLogin } = (await loadSocialLogin()) ?? (await untilReload());
  await SocialLogin.initialize({
    apple: { clientId: "com.Helpr.signin" },
    google: {
      iOSClientId:
        "830470550612-4q4rslusnsu72c62vo18udtjb638q8is.apps.googleusercontent.com",
      mode: "online",
    },
  });
  initialized = true;
}

// True iff @capgo/capacitor-social-login is actually wired into the
// native shell. On web this is always false. On native it should be true
// once the plugin pod is installed and SocialLogin.initialize() succeeded
// at app boot — see src/lib/nativeInit.ts.
//
// Using Capacitor.isPluginAvailable("SocialLogin") rather than just
// isNativePlatform() means we'll gracefully fall back to the web OAuth
// flow even on a hypothetical native build where the pod wasn't linked
// (instead of throwing "plugin not implemented" at the user).
export function isSocialLoginPluginAvailable(): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    return Capacitor.isPluginAvailable("SocialLogin");
  } catch {
    // Silent by design: this is a capability PROBE, and `false` is a valid
    // answer to "is the native plugin here?" — see the comment above, which
    // exists so an unlinked pod falls back to web OAuth instead of throwing
    // "plugin not implemented" at the user. A probe that cannot answer is not
    // a failure worth reporting.
    return false;
  }
}

// Heuristic: the @capgo/capacitor-social-login plugin returns
// platform-specific cancel errors. ASAuthorization on iOS throws
// ASAuthorizationError.canceled (code 1001), Google's SDK uses
// "SIGN_IN_CANCELLED". Web OAuth never reaches this path because the
// browser redirects away — cancels there don't return to us.
function isCancelError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const msg = raw.toLowerCase();
  return (
    msg.includes("cancel") ||
    msg.includes("canceled") ||
    msg.includes("cancelled") ||
    msg.includes("user cancel") ||
    msg.includes("aborted") ||
    msg.includes("1001")
  );
}

/**
 * Prod-errors sweep 12-01 (error_logs 77f779e1, 11-30): Apple's sheet fails with
 * "The operation couldn't be completed. (com.apple.AuthenticationServices.AuthorizationError error 1000.)".
 * 1000 is ASAuthorizationError.unknown, raised before any token exists, most often on an iPhone with no Apple
 * Account signed in; trying again fails the same way. 1001 (canceled) never reaches here (isCancelError).
 * Returns "apple_<code>" so the screen and login_failed can tell the codes apart.
 */
function appleAuthorizationErrorCode(err: unknown): string | null {
  const objMessage = (err as { message?: unknown } | null)?.message;
  const raw = err instanceof Error ? err.message : typeof objMessage === "string" ? objMessage : String(err ?? "");
  const m = raw.match(/AuthorizationError error (\d+)/);
  return m ? `apple_${m[1]}` : null;
}

/** The copy for Apple's 1000; the screens show its translation (auth.appleUnavailable). */
export const APPLE_UNAVAILABLE_COPY =
  "Sign in with Apple isn't available on this iPhone right now. Check that you're signed in to your Apple Account in Settings, or use your email instead.";

// Provider-aware error string. Re-uses recognizedAuthError so the social
// flow shows the same warm copy as the email/password flow, with a final
// fallback that names the provider.
function friendlyProviderError(provider: SocialProvider, err: unknown): string {
  const objMessage = (err as { message?: unknown } | null)?.message;
  const raw = err instanceof Error ? err.message : typeof objMessage === "string" ? objMessage : String(err ?? "");
  if (provider === "apple" && appleAuthorizationErrorCode(err) === "apple_1000") return APPLE_UNAVAILABLE_COPY;
  // OA-018: GoTrue's own error code first. "Unverified email with google",
  // "Multiple accounts with the same email" and "User is banned" are permanent
  // for this attempt, and the generic "give it another try?" below sent the
  // person round the same loop. Same copy as the web redirect path.
  const code = (err as { code?: unknown } | null)?.code;
  const specific = socialAuthErrorCopy(provider, typeof code === "string" ? code : null, raw);
  if (specific) return specific;
  if (!raw) return `${providerLabel(provider)} sign-in didn't work — give it another try?`;
  // OA-010: recognition is recognizedAuthError's null, never a comparison
  // against the generic fallback's wording (a copy edit silently broke that).
  return recognizedAuthError(raw) ?? `${providerLabel(provider)} sign-in didn't work — give it another try?`;
}

function providerLabel(provider: SocialProvider): string {
  return provider === "apple" ? "Apple" : "Google";
}

// Internal: the native sign-in path. Throws on any non-cancel failure so
// the caller's catch can run friendlyProviderError + hapticError.
async function nativeIdToken(
  provider: SocialProvider,
): Promise<{ idToken: string; appleCode: string | null; appleName: string | null }> {
  await initSocialLogin();
  const options =
    provider === "apple"
      ? { scopes: ["email", "name"] }
      : { scopes: ["email", "profile"] };
  const { SocialLogin } = (await loadSocialLogin()) ?? (await untilReload());
  const { result } = await SocialLogin.login({ provider, options } as Parameters<
    SocialLoginPlugin["login"]
  >[0]);
  const idToken = (result as { idToken?: string })?.idToken;
  if (!idToken) throw new Error(`${providerLabel(provider)} sign-in returned no idToken`);
  return {
    idToken,
    appleCode: provider === "apple" ? appleAuthorizationCode(result) : null,
    appleName: provider === "apple" ? appleFullName(result) : null,
  };
}

/**
 * App Store Review Guideline 4 (rejection 11-11, 1.0.4 build 7601): Sign in
 * with Apple must not ask for a name Apple already gave. Apple puts the name
 * in the native result (never in the id token), and only on the FIRST
 * authorization, so it is read here and saved right after sign-in.
 */
export function appleFullName(result: unknown): string | null {
  const r = result as {
    profile?: { givenName?: unknown; familyName?: unknown } | null;
    givenName?: unknown;
    familyName?: unknown;
  } | null;
  const part = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const given = part(r?.profile?.givenName) || part(r?.givenName);
  const family = part(r?.profile?.familyName) || part(r?.familyName);
  const full = [given, family].filter(Boolean).join(" ");
  return full || null;
}

/**
 * Save Apple's name onto the new profile, only where the profile has none (a
 * member's own edit always wins). Awaited before the app routes on, so Complete
 * Profile already sees it; a failure is reported and never blocks sign-in.
 */
async function saveAppleName(userId: string | null | undefined, appleName: string | null | undefined): Promise<void> {
  if (!userId || !appleName) return;
  try {
    // profiles.user_id is the auth id (profiles.id is its own key). Zero rows back
    // is fine: the profile already had a name, and that name wins.
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: appleName })
      .eq("user_id", userId)
      .or("full_name.is.null,full_name.eq.")
      .select("id");
    if (error) report(error, { severity: "warning", tags: { area: "auth", op: "saveAppleName" } });
  } catch (err) {
    report(err, { severity: "warning", tags: { area: "auth", op: "saveAppleName" } });
  }
}

/**
 * Q1791: the one-time Apple authorization code, iOS only. The plugin runs in its
 * default (legacy) token mode, where it does NOT spend the code itself and hands
 * it back as accessToken.token; `authorizationCode` is read first in case that
 * mode ever changes. The App ID is the client the code was issued to.
 */
function appleAuthorizationCode(result: unknown): string | null {
  if (Capacitor.getPlatform() !== "ios") return null;
  const r = result as { authorizationCode?: unknown; accessToken?: { token?: unknown } | null } | null;
  const code = typeof r?.authorizationCode === "string" ? r.authorizationCode : r?.accessToken?.token;
  return typeof code === "string" && code ? code : null;
}

/**
 * Q1791: hand the code to apple-token-store, which trades it with Apple for the
 * refresh token account deletion revokes (App Store Review 5.1.1(v)). Fire and
 * forget: a failure never blocks sign-in, it is only reported.
 */
function storeAppleToken(appleCode: string | null): void {
  if (!appleCode) return;
  void supabase.functions
    .invoke("apple-token-store", { body: { authorizationCode: appleCode, clientId: "com.Helpr" } })
    .then(({ error }) => {
      if (error) report(error, { severity: "warning", tags: { area: "auth", op: "appleTokenStore" } });
    });
}

async function nativeSignIn(provider: SocialProvider): Promise<void> {
  const { idToken, appleCode, appleName } = await nativeIdToken(provider);
  const { data, error } = await supabase.auth.signInWithIdToken({ provider, token: idToken });
  // Q446: the server refused to create an account nobody chose.
  const choice = error ? accountChoiceFrom(error) : null;
  if (choice) throw new AccountChoiceRequired({ ...choice, provider, idToken, appleCode, appleName });
  if (error) throw error;
  storeAppleToken(appleCode);
  await saveAppleName(data?.user?.id, appleName);
}

/** The hook's refusal, read off a GoTrue error (any shape). */
function accountChoiceFrom(err: unknown): AccountChoiceRef | null {
  const message = (err as { message?: unknown } | null)?.message;
  return parseAccountChoice(typeof message === "string" ? message : null);
}

// Public: drive an Apple or Google sign-in.
//   - On native (plugin available) → native ASAuthorization / GoogleSignIn flow
//     → supabase.auth.signInWithIdToken → returns { kind: "success" } so the
//     caller navigates to /home.
//   - On web (or any platform where the plugin isn't wired) → supabase
//     OAuth redirect flow → returns { kind: "redirecting" } so the caller
//     leaves the spinner up; the post-redirect handler picks up the
//     session.
//   - User cancels the native sheet → { kind: "cancelled" } (no scary
//     toast; the caller still fires hapticError so the cancel feels
//     intentional).
//   - Anything else → { kind: "error", message } with friendly copy.
//
// Never throws. The caller switches on `kind`.
// Flow audit 11-23 (A3): each outcome is counted (method only; a cancel and an account choice are not failures).
export async function signInWithProvider(
  provider: SocialProvider,
  opts: { redirectTo?: string; intent?: "signup" } = {},
): Promise<SocialSignInResult> {
  const r = await signInWithProviderOnce(provider, opts);
  if (r.kind === "success") track(AhaEvent.LoginSucceeded, { method: provider });
  else if (r.kind === "error") track(AhaEvent.LoginFailed, { method: provider, reason: r.errorCode ?? "provider_error" });
  else if (r.kind === "redirecting") track(AhaEvent.LoginRedirectStarted, { method: provider });
  return r;
}

async function signInWithProviderOnce(
  provider: SocialProvider,
  opts: { redirectTo?: string; intent?: "signup" },
): Promise<SocialSignInResult> {
  if (isSocialLoginPluginAvailable()) {
    try {
      await nativeSignIn(provider);
      // Remember the last successful method so the Login screen can show a
      // quiet "Last time you used Google" hint above the buttons.
      setLastAuthMethod(provider);
      return { kind: "success" };
    } catch (err) {
      // Q446: a question for the person, not a failure — before any report.
      if (err instanceof AccountChoiceRequired) return { kind: "choose", choice: err.choice };
      // A user backing out of the OS sheet is not a failure — it is the most
      // common outcome here, and reporting it would bury the real ones.
      if (isCancelError(err)) return { kind: "cancelled" };
      // Anything else IS worth monitoring: native social sign-in breaking
      // (an expired provider config, an unlinked pod, a bad client id) locks
      // people out of an entire login method, and the only other signal is a
      // toast the user sees and we never do.
      const code = (err as { code?: unknown } | null)?.code;
      report(err, {
        // An unverified provider email or a banned account is the person's
        // outcome, not a broken login method: keep it visible, not paging.
        severity: isExpectedSocialRefusal(typeof code === "string" ? code : null) ? "warning" : "error",
        tags: { area: "auth", op: "nativeSocialSignIn", provider },
      });
      const errorCode = appleAuthorizationErrorCode(err);
      return { kind: "error", message: friendlyProviderError(provider, err), ...(errorCode ? { errorCode } : {}) };
    }
  }

  // On NATIVE, never fall through to the web OAuth flow.
  //
  // supabase.auth.signInWithOAuth navigates the WebView, which on iOS opens an
  // in-app browser sheet and redirects back to this app's own origin — so the
  // sheet renders Helpr's OWN login page inside a browser chrome with an X in
  // the corner. The owner hit exactly that on a real device and reported it as
  // a screen they had never seen and did not recognise as theirs. It is a
  // second, worse login on top of the one they were already looking at.
  //
  // If the plugin is missing on a native build that is a BUILD defect (the pod
  // did not link). Say so plainly instead of papering over it with a duplicate
  // login surface the user cannot make sense of.
  if (Capacitor.isNativePlatform()) {
    return {
      kind: "error",
      message:
        provider === "apple"
          ? "Apple sign-in isn't available in this build. Use your email and password for now."
          : "Google sign-in isn't available in this build. Use your email and password for now.",
    };
  }

  // Web fallback — supabase.auth.signInWithOAuth navigates the browser
  // straight to the provider's authorization page. We can't observe the
  // outcome here; the post-redirect handler at /home (or redirectTo)
  // takes over.
  try {
    // Optimistically record the method we're about to use. If the user
    // bails out of the provider sheet, the hint stays accurate to their
    // *intent* — still useful as a "last time you tried Google" cue, and
    // gets overwritten the next time any auth method succeeds.
    setLastAuthMethod(provider);
    // OA-018: lets the boot-time capture (oauthRedirectError.ts) recognise a
    // failed round trip and explain it on Login instead of dropping it.
    const redirectTo = opts.redirectTo ?? `${getPublicOrigin()}/home`;
    markOAuthPending(provider, new URL(redirectTo, getPublicOrigin()).pathname, opts.intent);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo },
    });
    if (error) {
      // The browser never left, so no redirect is coming back to consume it.
      clearOAuthPending();
      return { kind: "error", message: friendlyProviderError(provider, error) };
    }
    return { kind: "redirecting" };
  } catch (err) {
    // Same reasoning as the native branch above: a broken web OAuth redirect
    // takes out a whole sign-in method, and the user-facing toast is the only
    // other place it would ever show up.
    clearOAuthPending();
    report(err, { severity: "error", tags: { area: "auth", op: "webSocialSignIn", provider } });
    return { kind: "error", message: friendlyProviderError(provider, err) };
  }
}

/**
 * Q446 "I'm new here": mark the server's pending choice, then run the same
 * sign-in again, which the hook now lets create the account. Native replays
 * the id token it already has; web goes back through the provider (it
 * remembers consent, so this is one quick round trip). With no provider (a
 * web refusal that lost its marker) only the mark is made, and the result
 * says so.
 */
export async function continueAsNewAccount(
  choice: AccountChoice,
  opts: { redirectTo?: string } = {},
): Promise<SocialSignInResult | { kind: "marked" }> {
  const { data, error } = await supabase.rpc("choose_new_social_account", { p_choice: choice.choiceId });
  if (error) {
    report(error, { severity: "error", tags: { area: "auth", op: "chooseNewSocialAccount" } });
    return { kind: "error", message: "We couldn't save that choice. Check your connection and try again." };
  }
  // Older than 30 minutes, or already used: the person starts over.
  if (data !== true) {
    return { kind: "error", message: "That took a little too long. Tap the sign-in button again and choose once more." };
  }
  if (!choice.provider) return { kind: "marked" };
  const provider = choice.provider;
  if (choice.idToken) {
    const { data: signedIn, error: signInError } = await supabase.auth.signInWithIdToken({ provider, token: choice.idToken });
    if (!signInError) {
      setLastAuthMethod(provider);
      storeAppleToken(choice.appleCode ?? null);
      await saveAppleName(signedIn?.user?.id, choice.appleName);
      // The fall-through below counts itself (signInWithProvider); this replay was the one success never counted.
      track(AhaEvent.LoginSucceeded, { method: provider });
      return { kind: "success" };
    }
    // An expired token or a second refusal: start the native sheet over.
    const code = (signInError as { code?: unknown }).code;
    report(signInError, {
      severity: isExpectedSocialRefusal(typeof code === "string" ? code : null) ? "warning" : "error",
      tags: { area: "auth", op: "nativeSocialSignInNew", provider },
    });
  }
  return signInWithProvider(provider, opts);
}

/**
 * Q446 Profile > Security > Sign-in methods: connect Apple or Google to the
 * signed-in account (supabase.auth.linkIdentity). Needs manual linking on in
 * the auth config; without it GoTrue answers manual_linking_disabled, which
 * socialAuthErrorCopy explains. Web returns to Profile > Security, whose card
 * reads the outcome.
 */
export async function connectProvider(provider: SocialProvider): Promise<SocialSignInResult> {
  if (isSocialLoginPluginAvailable()) {
    try {
      const { idToken: token, appleCode } = await nativeIdToken(provider);
      const { error: linkError } = await supabase.auth.linkIdentity({ provider, token });
      if (linkError) throw linkError;
      // Q1791: an Apple identity linked here is revoked on deletion too.
      storeAppleToken(appleCode);
      return { kind: "success" };
    } catch (err) {
      if (isCancelError(err)) return { kind: "cancelled" };
      const code = (err as { code?: unknown } | null)?.code;
      report(err, {
        severity: code === "identity_already_exists" ? "warning" : "error",
        tags: { area: "auth", op: "nativeConnectProvider", provider },
      });
      return { kind: "error", message: friendlyProviderError(provider, err) };
    }
  }
  // A native build without the plugin never falls back to a web redirect.
  const nativeShell = Capacitor.isNativePlatform();
  if (nativeShell) return { kind: "error", message: `${providerLabel(provider)} sign-in isn't available in this build.` };
  try {
    const redirectTo = `${getPublicOrigin()}/profile?tab=security`;
    markOAuthPending(provider, "/profile");
    const { error } = await supabase.auth.linkIdentity({ provider, options: { redirectTo } });
    if (error) {
      clearOAuthPending();
      return { kind: "error", message: friendlyProviderError(provider, error) };
    }
    return { kind: "redirecting" };
  } catch (err) {
    clearOAuthPending();
    report(err, { severity: "error", tags: { area: "auth", op: "webConnectProvider", provider } });
    return { kind: "error", message: friendlyProviderError(provider, err) };
  }
}

// Back-compat named exports — the existing tests still reference these
// directly. They throw on failure so the legacy "try/catch around
// nativeAppleSignIn" call sites keep working.
export async function nativeAppleSignIn(): Promise<void> {
  await nativeSignIn("apple");
}

export async function nativeGoogleSignIn(): Promise<void> {
  await nativeSignIn("google");
}
