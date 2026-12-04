import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { getPublicResetPasswordUrl } from "@/lib/authRedirects";
import { toast } from "sonner";
import { Loader2, Check, X } from "lucide-react";
import AuthShell from "@/components/auth/AuthShell";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { TurnstileField, type TurnstileHandle } from "@/components/auth/TurnstileField";
import { isCaptchaError } from "@/lib/turnstile";
import { runWithCaptcha } from "@/hooks/useCaptcha";
import { recognizedAuthError } from "@/lib/authErrors";
import { wordInLang } from "@/lib/i18n/inLang";
import { isTransportFailure } from "@/lib/loginTransport";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { hapticMedium, hapticSuccess, hapticError } from "@/lib/haptics";
import { report as reportError } from "@/lib/errorLogger";
import { track, AhaEvent } from "@/lib/analytics";
import { useLanguage } from "@/lib/i18n/language";
import { LanguageToggle } from "@/components/LanguageToggle";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

const RESEND_COOLDOWN_S = 60;
// F260b (audit 11-10): the reset-link send can take 4-10 s on prod. After this
// long the screen says the send is still going, so nobody presses twice or leaves.
const SLOW_SEND_MS = 3000;

const ForgotPassword = () => {
  // Tab title tracks the h1 verbatim. The screen used to carry three nouns for
  // one thing — h1 "Password Reset", tab "Reset Your Password", and the link
  // that gets you here "Forgot Password?" — so the browser tab named a page the
  // page did not call itself. "Reset Password" is the settled noun for both
  // (owner, V4); the sign-in link keeps "Forgot Password?" because it describes
  // the user's SITUATION, not this page's title.
  // Q401a: the same table api/share.ts serves pre-JS (src/lib/publicPageMeta.mjs), noindex included.
  usePageMeta(NOINDEX_PAGE_META["/forgot-password"]);
  const { t } = useLanguage();
  // The address typed on /login comes along in router state (A3-C12).
  const carried = (useLocation().state as { email?: unknown } | null)?.email;
  const [email, setEmail] = useState(typeof carried === "string" ? carried : "");
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) { setSlow(false); return; }
    const id = window.setTimeout(() => setSlow(true), SLOW_SEND_MS);
    return () => window.clearTimeout(id);
  }, [loading]);
  const [sent, setSent] = useState(false);
  // Flow audit 11-23 (B3): a send that never reached the server (offline, fetch
  // rejected, 5xx) says nothing about the address, so it gets an inline error
  // instead of the "Check your inbox" screen.
  const [sendFailed, setSendFailed] = useState(false);
  // Resend cooldown — counts down from 60s after each send so users can
  // re-trigger the email without spam-clicking but also know how long to
  // wait. Supabase rate-limits server-side anyway; this is just the UX.
  const [resendCooldown, setResendCooldown] = useState(0);
  const [showEmailError, setShowEmailError] = useState(false);
  // Focused when a submit is rejected — the error line alone is easy to miss
  // on a one-field form, and putting the caret back in the field is the
  // shortest path to fixing it. Same move SignupStep1's handleContinue makes.
  const emailRef = useRef<HTMLInputElement>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  // Anti-enumeration: this screen MUST behave identically whether the
  // address is registered or not. Leaking "no user with that email" hands
  // an attacker a free user-existence oracle. We surface only rate-limit
  // responses (a useful "slow down" signal) inline; every other error —
  // including a "user not found" path — is silently treated as success
  // so the screen doesn't reveal registration state.
  const performSend = async () => {
    hapticMedium();
    setSendFailed(false);
    setLoading(true);
    // Flow audit 11-23 (A3): requested / sent / failed, with a reason code only (never the address).
    track(AhaEvent.PasswordResetRequested);
    // Never held on the security box unless the server refuses (A3-B1);
    // runWithCaptcha re-arms the single-use token for the resend.
    const { error } = await runWithCaptcha(turnstileRef.current, (captchaToken) =>
      supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: getPublicResetPasswordUrl(),
        captchaToken,
      }));
    setLoading(false);
    if (error) {
      // A refused security check (Q1314) must NOT take the neutral "check your
      // inbox" path below: nothing was sent, and saying so reveals nothing
      // about whether the address has an account.
      if (isCaptchaError(error.message)) {
        track(AhaEvent.PasswordResetFailed, { reason: "captcha" });
        hapticError();
        toast.error(recognizedAuthError(error.message) ?? t("forgot.captchaFailed"));
        return false;
      }
      const msg = (error.message ?? "").toLowerCase();
      if (msg.includes("rate") || msg.includes("limit") || msg.includes("too many")) {
        track(AhaEvent.PasswordResetFailed, { reason: "rate_limit" });
        hapticError();
        toast.error(t("forgot.tooMany"));
        return false;
      }
      // A transport failure (no connection, AuthRetryableFetchError, our
      // captcha case already handled above) never reached the account lookup,
      // so naming it leaks nothing. Only these show the inline error; every
      // server answer about the address still falls through below.
      if (isTransportFailure(error)) {
        track(AhaEvent.PasswordResetFailed, { reason: "transport" });
        hapticError();
        setSendFailed(true);
        return false;
      }
      // Fall through: success-shaped UX even on error.
      track(AhaEvent.PasswordResetFailed, { reason: "server" });
      //
      // But NOT silence. The neutral UX above is right — telling the user "no
      // account with that email" is a free user-existence oracle — and it is
      // also the only place in this flow where a real failure could surface.
      // Before this report() the screen was indistinguishable in BOTH
      // directions: a user whose reset genuinely never sent saw "Check your
      // inbox", and so did we. A password reset that silently doesn't send is
      // the single worst failure this screen has, because the user's only
      // recourse — press the button again — reproduces it exactly.
      //
      // Anti-enumeration is about what we tell the USER, not about what we
      // tell ourselves. This keeps the user-facing behaviour byte-identical
      // and gives operators the one signal they had no way to get. The email
      // is deliberately NOT included in the payload — that would recreate the
      // oracle inside the monitoring tool.
      // errorLogger, NOT `@/lib/sentry` directly. A static `@/lib/sentry`
      // import here pulled all of @sentry/react into the shared chunk, which
      // defeated main.tsx's deliberate `import("./lib/sentry")` deferral —
      // the one its own comment says was costing ~4s of FCP on slow
      // connections. errorLogger fans out to Sentry and PostHog behind a
      // dynamic import for exactly this reason (see its comment above
      // `fanOutToObservability`), and also writes the `error_logs` row, so
      // this reports strictly MORE than the direct call did.
      reportError(error, {
        severity: "error",
        tags: { area: "auth", flow: "password-reset-request" },
        context: {
          note: "resetPasswordForEmail failed; user was shown the neutral success state",
        },
      });
    }
    if (!error) track(AhaEvent.PasswordResetSent);
    hapticSuccess();
    setResendCooldown(RESEND_COOLDOWN_S);
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!emailValid) {
      setShowEmailError(true);
      hapticError();
      emailRef.current?.focus();
      return;
    }
    const ok = await performSend();
    if (ok) {
      setSent(true);
      // Neutral copy — doesn't confirm the email exists ("If that email
      // is registered, we've sent…") so the screen reads identically for
      // non-existent addresses too.
    }
  };

  const handleResend = async () => {
    if (loading || resendCooldown > 0) return;
    await performSend();
  };

  // ONE auth shell (owner, V4): Login's exact prop set — `noWebChrome` (no
  // nav, no footer) and `centerColumn` (centred column + ambient wash), no
  // desktopBrandPanel (it drew a second, pinned chevron at lg+).
  //
  // The way back to /login (owner: "yes the back button belongs here") is now
  // the "Back to log in" link at the card's foot, and the email-sent step
  // keeps its X inside the card's top-right corner (owner: "delete title
  // here and put the x in the box").
  return (
    // Spec v2 rebuild (audit 2026-10-21): the same centered card as /login —
    // H mark, one sentence-case heading, the field, then "Back to log in" as a
    // text link at the foot (/login's own card has no back arrow either).
    <AuthShell hideHeader hideBack centerColumn maxWidth="sm" noWebChrome>
      <div className="relative liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-6">
        {sent && (
          <Link
            to="/"
            aria-label={t("forgot.close")}
            className="absolute top-3 right-3 z-10 w-11 h-11 rounded-full flex items-center justify-center transition-colors active:scale-[0.94] hover:bg-[hsl(var(--olivewood)/0.08)]"
            style={{ color: "hsl(var(--olivewood))" }}
          >
            <X className="w-4 h-4" />
          </Link>
        )}
        <AuthCardHead
          testId="forgot-card-head"
          title={sent ? t("forgot.sentTitle") : t("forgot.title")}
          sub={sent ? undefined : t("forgot.sub")}
        />
        {sent ? (
          <div className="text-center space-y-4">
            {/* Neutral confirmation copy — leaks no signal about whether
                the address is registered (see performSend comment). */}
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {t("forgot.sentLead")}{" "}
              <span className="font-semibold" style={{ color: "hsl(var(--olivewood))" }}>
                {email}
              </span>
              {" "}{t("forgot.sentTail")}
            </p>
            <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {t("forgot.spamHint")}
            </p>
            {/* Signup-confusion 11-19: the neutral line above never says whether the address has an account, so the
                way to make one sits right under it, carrying the typed address (router state, never the URL). */}
            <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-forgot-no-account="">
              {t("forgot.noAccount")}{" "}
              <Link to="/signup" state={{ email: email.trim() }} className="font-bold inline-flex items-center min-h-11 px-1 underline underline-offset-2" style={{ color: "hsl(var(--bark))" }} data-forgot-create-account="">
                {t("forgot.createOne")}
              </Link>
            </p>
            {/* F260a (audit 11-10): a person whose reset email never comes had no way on but waiting. */}
            <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-forgot-support="">
              {t("forgot.stillNothing")}{" "}
              <Link to={`/support?topic=login&subject=${encodeURIComponent(wordInLang("fd.sub.resetEmail", "My password reset email didn’t arrive"))}`} className="font-semibold underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
                {t("forgot.contactSupport")}
              </Link>
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                className="flex-1 rounded-full"
                onClick={() => setSent(false)}
              >
                {t("forgot.useAnother")}
              </Button>
              <Button
                variant="primary"
                type="button"
                className="flex-1 rounded-full"
                onClick={handleResend}
                disabled={loading || resendCooldown > 0}
                style={{ opacity: resendCooldown > 0 ? 0.6 : 1 }}
              >
                {loading
                  ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t("forgot.sending")}</>
                  : resendCooldown > 0
                    ? t("forgot.resendIn", { s: resendCooldown })
                    : t("forgot.resend")}
              </Button>
            </div>
            {slow && <p role="status" data-forgot-slow="" className="text-ds-12 text-center font-sans text-muted-foreground">{t("forgot.stillSending")}</p>}
          </div>
        ) : (
            <form
              onSubmit={handleSubmit}
              // `required` + type="email" stay on the input for semantics, but
              // the browser's own validation bubble would intercept the submit
              // and replace our inline message with a native tooltip — so the
              // "name what's missing" path below could never run. React owns
              // the validation on this form.
              noValidate
              className="space-y-4"
            >
              <div className="space-y-2">
                <Label htmlFor="email" className="text-ds-13 font-sans font-medium">{t("login.email")}</Label>
                <div className="relative">
                  {/* F029 (owner UI audit 11-09): no envelope icon; the field is styled exactly as Log in's email field. */}
                  <Input
                    ref={emailRef}
                    id="email"
                    type="email"
                    inputMode="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                        value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (sendFailed) setSendFailed(false);
                      if (showEmailError) setShowEmailError(false);
                    }}
                    required
                    autoComplete="email"
                    aria-invalid={showEmailError}
                    aria-describedby={showEmailError ? "fp-email-error" : undefined}
                    className={`${emailValid ? "pr-10" : ""} rounded-ds-md bg-white/60 dark:bg-white/5 border-[hsl(var(--bark)/0.28)] dark:border-white/15 shadow-[inset_0_1px_2px_hsl(var(--ink-deep)/0.05)] placeholder:text-[hsl(var(--olivewood)/0.8)] ${showEmailError ? "!border-destructive focus-visible:!border-destructive" : ""}`}
                  />
                  {emailValid && (
                    <Check
                      className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none"
                      aria-hidden
                    />
                  )}
                </div>
                {/* text-destructive-ink + the X glyph, matching SignupStep1 and
                    ResetPassword's "Passwords don't match" line. This was the
                    one auth error message painted in burnt-sienna with no
                    icon — the same colour the screen uses for decorative
                    eyebrows and the Mail badge, so it did not read as an
                    error at all. */}
                {showEmailError && (
                  <p id="fp-email-error" role="alert" className="inline-flex items-center gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]">
                    <X className="w-3.5 h-3.5" aria-hidden />
                    {/* Two messages, not one. An untouched field and a
                        malformed address are different problems, and "Enter a
                        valid email address" on an EMPTY field reads as an
                        accusation about something the user never typed. Same
                        split SignupStep1 uses. */}
                    {email.trim() ? t("forgot.emailInvalid") : t("forgot.emailMissing")}
                  </p>
                )}
              </div>
              <Button
                variant="primary"
                type="submit"
                className="w-full rounded-full"
                size="authMain"
                // Loading-only disable (owner, V5). It used to also disable on
                // `!emailValid`, which made the inline error above unreachable
                // — the button the user would have tapped to find out what was
                // wrong was the thing being withheld until they'd already
                // fixed it. Now tapping empty runs handleSubmit, which names
                // the missing field and returns WITHOUT calling
                // resetPasswordForEmail (so the 60s resend cooldown still arms
                // only on a real attempt).
                disabled={loading}
              >
                {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t("forgot.sending")}</> : t("forgot.send")}
              </Button>
              {slow && <p role="status" data-forgot-slow="" className="text-ds-12 text-center font-sans text-muted-foreground">{t("forgot.stillSending")}</p>}
            </form>
        )}
        {sendFailed && (
          <p role="alert" data-forgot-send-failed="" className="flex items-center justify-center gap-1 text-ds-13 text-center font-sans text-[hsl(var(--destructive-ink))]">
            <X className="w-3.5 h-3.5 shrink-0" aria-hidden />
            {t("forgot.sendFailed")}
          </p>
        )}
        {/* Turnstile for resetPasswordForEmail (Q1314), mounted in BOTH states
            so the "sent" screen's resend carries a token too. */}
        <TurnstileField ref={turnstileRef} action="password_reset" />
        <p className="text-center text-ds-13 text-muted-foreground">
          {t("forgot.remembered")}{" "}
          {/* F259h (audit 11-10): the 16px-tall link now has a 44px tap box. */}
          <Link to="/login" className="font-bold inline-flex items-center min-h-11 px-2" style={{ color: "hsl(var(--bark))" }}>
            {t("forgot.backToLogin")}
          </Link>
        </p>
      </div>
      {/* F029 (owner UI audit 11-09): English / Español under the card, as on Log in and Sign up. */}
      <div className="flex justify-center pt-3" data-forgot-language="">
        <LanguageToggle />
      </div>
    </AuthShell>
  );
};

export default ForgotPassword;
