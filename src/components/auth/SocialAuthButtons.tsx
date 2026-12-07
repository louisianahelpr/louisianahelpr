// SocialAuthButtons — the single block of "Continue with Apple /
// Continue with Google" buttons used on both /login and /signup.
//
// Drives all branching through signInWithProvider in src/lib/socialAuth.ts
// so the per-provider flow stays in one place. The buttons themselves
// only know:
//   - render the provider mark + the full label ("Continue with Apple"),
//     which is also the button's accessible name
//   - keep a spinner while sign-in is in flight
//   - on cancel → hapticError + dismissable toast (no scary copy)
//   - on success (native) → navigate to redirectTo (default /home)
//   - on redirecting (web OAuth) → keep spinner up, the browser is about
//     to leave the page anyway
//   - on error → hapticError + toast with friendly copy
//
// Apple HIG requires Apple to appear above (or at least equally prominent
// to) any other third-party sign-in option, so Apple renders first.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { hapticError } from "@/lib/haptics";
import { report } from "@/lib/errorLogger";
import { ACCOUNT_CHOICE_RETRY_COPY, clearAccountChoiceRetry, markAccountChoiceRetry, peekAccountChoiceRetry } from "@/lib/accountChoiceRetry";
// Type only: erased from the bundle, so the dialog code still loads on demand.
import type { AccountChoiceDialog as AccountChoiceDialogComponent } from "@/components/auth/AccountChoiceDialog";
import {
  continueAsNewAccount,
  signInWithProvider,
  type AccountChoice,
  type SocialProvider,
  type SocialSignInResult,
} from "@/lib/socialAuth";
// Loaded on demand: the dialog pulls in the Radix dialog stack (~19 KB gz),
// which /login and /signup must not load up front for a question almost nobody
// is asked (critical-path budget Q178, scripts/perf/critical-path-budget.json).
// An effect, not React.lazy: a lazy component suspends Login's first render,
// React may discard it, and takeOAuthRedirectError() (read once, in Login's
// state initializer) then hands the re-render null, so the dialog never opened.
type AccountChoiceDialogType = typeof AccountChoiceDialogComponent;
/** Exported for its test (src/components/auth/accountChoiceEmptyModule.test.tsx). */
export function useAccountChoiceDialog(needed: boolean, onLoadFailed: () => void): AccountChoiceDialogType | null {
  const [Dialog, setDialog] = useState<AccountChoiceDialogType | null>(null);
  // A ref, so a new callback each render does not re-run the import.
  const failed = useRef(onLoadFailed);
  failed.current = onLoadFailed;
  useEffect(() => {
    if (!needed || Dialog) return;
    let live = true;
    // Written BEFORE the download: a stale-download failure makes the app
    // reload at once (src/lib/chunkReload.ts, before this catch can run), and
    // the reload loses the question; Log In then reads this and says why the
    // person is back. Cleared as soon as the dialog's code arrives.
    markAccountChoiceRetry();
    accountChoiceDialog()
      // Empty (a prevented preload): wait for the reload, or fail into the catch below, which reports it and
      // clears the choice. Never a silent return: the person would be left with no question and no message.
      .then((m) => m ?? untilReload())
      .then((m) => {
        clearAccountChoiceRetry();
        if (live) setDialog(() => m.AccountChoiceDialog);
      })
      .catch((err: unknown) => {
        report(err, { severity: "error", tags: { area: "auth", op: "loadAccountChoiceDialog" } });
        if (err instanceof ModuleUnavailableError) clearAccountChoiceRetry(); // no reload follows: no note
        // Never a silent drop (lh-silent-failure review, 2026-10-05): the
        // person was asked nothing and has no account yet, so say so and
        // clear the choice; their next tap asks again (and re-imports).
        if (live) failed.current();
      });
    return () => { live = false; };
  }, [needed, Dialog]);
  return Dialog;
}
import { userFacingError } from "@/lib/userFacingError";
import { useLanguage } from "@/lib/i18n/language";
import { isSocialInAppBrowser } from "@/lib/inAppBrowser";
import { loadModule, ModuleUnavailableError, untilReload } from "@/lib/loadModule";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

// Loaded alone, then called: work chained straight onto import() runs inside Vite's preload wrapper, where a
// failure reads as a broken chunk (dynamicImportThenDoesNoWork).
const accountChoiceDialog = () => loadModule(() => import("@/components/auth/AccountChoiceDialog"));

interface SocialAuthButtonsProps {
  // Where to navigate after a successful native sign-in. Defaults to /home.
  redirectTo?: string;
  // Q446: a web sign-in that came back needing the one-account choice
  // (Login reads it from the redirect, oauthRedirectError.ts).
  initialChoice?: AccountChoice | null;
  // FTU-0004: "signup" on the Create account form. A tap there already answered "Is this your first time here?", so a
  // refusal (no account for this Apple/Google sign-in) makes the account at once, with no dialog.
  intent?: "signup";
}

export function SocialAuthButtons({
  redirectTo,
  initialChoice = null,
  intent,
}: SocialAuthButtonsProps) {
  // Q446: the one-account question, from a native refusal or the web redirect.
  const [choice, setChoice] = useState<AccountChoice | null>(initialChoice);
  const navigate = useNavigate();
  const { t } = useLanguage();
  // FTU-0004: a choice from a Create account tap is never asked; it goes straight to "I'm new here".
  const autoNew = choice?.intent === "signup";
  const autoStarted = useRef<string | null>(null);
  useEffect(() => {
    if (!choice || choice.intent !== "signup" || autoStarted.current === choice.choiceId) return;
    autoStarted.current = choice.choiceId;
    void continueAsNewAccount(choice, { redirectTo }).then((result) => {
      switch (result.kind) {
        case "success":
          setChoice(null);
          navigate(redirectTo ? new URL(redirectTo, window.location.origin).pathname : "/home", { replace: true });
          return;
        case "redirecting":
          return; // the browser is leaving for the provider
        case "choose":
          // A second refusal: ask after all (no intent, so the dialog opens).
          setChoice({ ...result.choice, intent: undefined });
          return;
        case "marked":
          setChoice(null);
          toast(t("auth.signupTapAgain"), { id: "account-choice" });
          return;
        case "cancelled":
          setChoice(null);
          return;
        case "error":
          hapticError();
          setChoice(null);
          toast.error(userFacingError(result.message, t("auth.signupTapAgain")), { id: "account-choice" });
          return;
      }
    });
  }, [choice, redirectTo, navigate, t]);
  // Back after a reload that lost the question (see src/lib/accountChoiceRetry.ts).
  // Peek in the initializer, clear after commit: a discarded first render
  // must not consume the note (it did on /signup, seen in a browser 2026-10-05).
  const [retryNote] = useState(() => peekAccountChoiceRetry());
  useEffect(() => {
    if (retryNote) clearAccountChoiceRetry();
  }, [retryNote]);
  const AccountChoiceDialog = useAccountChoiceDialog(choice !== null && !autoNew, () => {
    // The note the hook wrote stays: recovery may still reload this page
    // (its later attempts wait 5-40 s), and then it is the only message left.
    setChoice(null);
    hapticError();
    toast.error(ACCOUNT_CHOICE_RETRY_COPY, { id: "account-choice" });
  });
  return (
    // STACKED, one provider per full-width row, each showing its mark AND its
    // word. Settled 2026-08-22 — do not flip this again without reading the
    // history, because it has now been changed three times:
    //
    //   1. side-by-side, icons only  → objection: "a bare icon in a half-width
    //      box" (the box was sized for a label it did not have)
    //   2. stacked, icons only       → the box got smaller but the icon was
    //      still unlabelled
    //   3. side-by-side, labelled    → fixed the label, reopened (1)'s layout
    //   4. STACKED, labelled         ← here. Both halves of the objection are
    //      answered: every button has a word, and no button is a wide box with
    //      a small mark adrift in it.
    //
    // The ~59pt a two-column row would save is real, and it is not worth
    // reopening a question that has already cost four passes.
    //
    // Apple renders FIRST (top). Apple's HIG asks that Sign in with Apple be at
    // least as prominent as any other third-party option; identical full-width
    // rows with Apple leading satisfies that.
    <>
      {retryNote && (
        <p role="status" className="mb-4 text-center text-ds-12 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {ACCOUNT_CHOICE_RETRY_COPY}
        </p>
      )}
      <div className="flex flex-col gap-4">
        <SocialAuthButton provider="apple" redirectTo={redirectTo} intent={intent} onChoose={setChoice} />
        {/* 11-07: Google refuses sign-in inside Facebook's and Instagram's built-in browser (a shared post opens
            there), so the button would only fail; say how to use Google instead. */}
        {isSocialInAppBrowser() ? <GoogleInAppNote /> : <SocialAuthButton provider="google" redirectTo={redirectTo} intent={intent} onChoose={setChoice} />}
        {choice && !autoNew && AccountChoiceDialog && (
          <AccountChoiceDialog choice={choice} onDone={() => setChoice(null)} onChoice={setChoice} redirectTo={redirectTo} />
        )}
      </div>
    </>
  );
}

interface SocialAuthButtonProps {
  provider: SocialProvider;
  redirectTo?: string;
  intent?: "signup";
  onChoose: (choice: AccountChoice) => void;
}

function SocialAuthButton({ provider, redirectTo, intent, onChoose }: SocialAuthButtonProps) {
  const [loading, setLoading] = useState(false);
  // Prod 12-01: Apple's error 1000 (no Apple Account on this iPhone) stays on screen, not only in a toast.
  const [unavailable, setUnavailable] = useState(false);
  const navigate = useNavigate();
  const { t } = useLanguage();

  // Board 37/55 + audit L11 (2026-10-20): "Continue with Apple" / "Continue
  // with Google" on Log in AND Create account, so one wording serves both
  // (Apple's HIG lists "Continue with Apple" among its approved titles).
  const providerName = provider === "apple" ? "Apple" : "Google";
  const label = t("auth.continueWith", { provider: providerName });

  const handleClick = async () => {
    setLoading(true);
    setUnavailable(false);
    const result: SocialSignInResult = await signInWithProvider(provider, { redirectTo, intent });

    switch (result.kind) {
      case "success": {
        // Navigate to the post-sign-in landing. The SPA's new-user-routing
        // guard will redirect to /complete-profile for first-time users.
        const target = redirectTo
          ? new URL(redirectTo, window.location.origin).pathname
          : "/home";
        navigate(target, { replace: true });
        return;
      }
      case "redirecting":
        // Browser is leaving the page — keep the spinner up so the user
        // doesn't tap twice. No setLoading(false).
        return;
      case "choose":
        // Q446: no account matched and none was made. Ask before creating, unless the tap came from Create account
        // (FTU-0004: the parent then makes the account with no question).
        setLoading(false);
        onChoose(intent === "signup" ? { ...result.choice, intent } : result.choice);
        return;
      case "cancelled":
        // Per memory rule "warm copy + hapticError on secondary error
        // toasts" — even a cancel deserves a small haptic so the user
        // knows the tap registered.
        hapticError();
        // Stable id collapses any repeat into a single toast — the native
        // Apple/Google flow can resolve more than once (plugin reject +
        // redirect listener), which otherwise stacked identical toasts.
        toast(`${providerName} sign-in cancelled.`, { id: `social-auth-${provider}` });
        setLoading(false);
        return;
      case "error":
        hapticError();
        if (result.errorCode === "apple_1000") {
          // Trying again fails the same way on this phone, so say what to check, in the member's language.
          setUnavailable(true);
          toast.error(t("auth.appleUnavailable"), { id: `social-auth-${provider}` });
        } else {
          toast.error(userFacingError(result, t("auth.socialFailed", { provider: providerName })), { id: `social-auth-${provider}` });
        }
        setLoading(false);
        return;
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="lg"
        // w-full in its own row. h-12 keeps the 44pt minimum
        // target with room to spare.
        className={`w-full h-12 rounded-full gap-2 ${provider === "apple" ? "border-transparent" : "border-border/70 hover:bg-muted/40"}`}
        // Board 37/55 (owner, 2026-10-20): Apple is the solid button (ink fill,
        // white mark and text; it inverts to a light fill in dark mode, as
        // Apple's own black/white button pair does). Google stays outline.
        style={provider === "apple" ? { backgroundColor: "hsl(var(--foreground))", color: "hsl(var(--background))" } : undefined}
        data-provider={provider}
        onClick={handleClick}
        disabled={loading}
        // The visible label is the accessible name; only the spinner, which
        // has no text, needs an aria-label.
        aria-label={loading ? t("auth.connecting") : undefined}
      >
        {loading ? (
          <Loader2 className="w-5 h-5 animate-spin" />
        ) : (
          <>
            {provider === "apple" ? <AppleMark /> : <GoogleMark />}
            {/* The visible label. Its absence is the whole reason this block was
                stacked into full-width rows — an unlabelled icon in a box wide
                enough for text reads as a rendering failure. */}
            <span className="font-sans font-semibold text-ds-15">
              {label}
            </span>
          </>
        )}
      </Button>
      {unavailable && (
        <p role="alert" data-apple-unavailable="" className="-mt-2 text-center text-ds-13 font-sans text-destructive-ink">
          {t("auth.appleUnavailable")}
        </p>
      )}
    </>
  );
}

function GoogleInAppNote() {
  const { t } = useLanguage();
  // FTU-0019: saying Google won't work here was not enough; the person also needs the way out of Facebook's browser
  // (an email sign-up started here finishes in another browser, where the waiting page and drafts are not).
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast(t("auth.inAppCopied"), { id: "in-app-copy" });
    } catch (err) {
      // No clipboard in this web view (or it was refused): say how to copy by hand.
      report(err, { severity: "info", tags: { area: "auth", op: "inAppCopyLink" } });
      toast.error(t("auth.inAppCopyFailed"), { id: "in-app-copy" });
    }
  };
  return (
    <div data-in-app-help="" className="space-y-2 text-center text-ds-13 font-sans text-muted-foreground">
      <p data-in-app-way-out="">{t("auth.inAppWayOut")}</p>
      <Button type="button" variant="outline" size="sm" className="min-h-11 rounded-full" data-in-app-copy="" onClick={() => void copyLink()}>
        {t("auth.inAppCopy")}
      </Button>
      <p data-google-in-app="">{t("auth.googleInApp")}</p>
    </div>
  );
}

function AppleMark() {
  return (
    <svg
      className="w-5 h-5"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M17.05 12.04c-.03-2.93 2.39-4.34 2.5-4.41-1.36-1.99-3.48-2.27-4.24-2.3-1.81-.18-3.53 1.06-4.45 1.06-.92 0-2.34-1.03-3.85-1-1.98.03-3.81 1.15-4.83 2.92-2.06 3.57-.53 8.85 1.48 11.75.98 1.42 2.15 3.02 3.69 2.96 1.48-.06 2.04-.96 3.83-.96 1.79 0 2.29.96 3.86.93 1.59-.03 2.6-1.45 3.57-2.88 1.13-1.65 1.59-3.25 1.62-3.33-.04-.02-3.11-1.19-3.14-4.74zM14.13 3.5c.81-.99 1.36-2.36 1.21-3.72-1.17.05-2.59.78-3.43 1.76-.75.87-1.41 2.27-1.23 3.6 1.31.1 2.64-.66 3.45-1.64z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
