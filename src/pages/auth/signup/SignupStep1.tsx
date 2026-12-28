// SignupStep1 — the one sign-up form ("Create your account"). There is no step 2 (owner 11-23).
//
// Extracted from src/pages/auth/Signup.tsx. Owns no state of its own; every
// field is a controlled input bound to props lifted into the parent.
// Validation lives in the parent (validateAccountStep).
//
// Reusable input/label class constants are passed in so the parent stays
// the single source of truth for form styling.

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { AuthCardMarkRow } from "@/components/auth/AuthCardHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowBigUp, Eye, EyeOff, Check, X } from "lucide-react";
import { SocialAuthButtons } from "@/components/auth/SocialAuthButtons";
import { signupChoiceWaiting, takeOAuthRedirectError } from "@/lib/oauthRedirectError";
import { OrRule } from "@/components/auth/OrRule";
import { SOCIAL_SIGN_IN_ENABLED } from "@/lib/socialAuth";
import { AuthModeTabs } from "@/components/auth/AuthModeTabs";
import { safeInternalRedirect } from "@/lib/authRedirects";
import { loginUrlFor } from "@/lib/jobIntent";
import {
  pendingEmailTypo,
  PASSWORD_MIN_LENGTH,
  NEW_PASSWORD_RULES,
  passwordProblem,
  unmetPasswordRules,
} from "./signupHelpers";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { PasswordRuleList } from "@/components/auth/PasswordRuleList";
import { noteSignupStopped, type SignupStop } from "./signupStopped";
import { ReferralCodeField } from "./ReferralCodeField";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

export interface SignupStep1Props {
  /** First and last name, side by side, both required (owner 2026-10-26: names on screen 1). */
  firstName: string;
  setFirstName: (v: string) => void;
  lastName: string;
  setLastName: (v: string) => void;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  acceptedPolicies: boolean;
  setAcceptedPolicies: (v: boolean) => void;
  /** 18+ attestation — a hard requirement (legal age gate), UNCHECKED by default. */
  ageConfirmed: boolean;
  setAgeConfirmed: (v: boolean) => void;
  /** Marketing / promotional email opt-in — UNCHECKED by default, persisted to profiles.marketing_consent. */
  marketingConsent: boolean;
  setMarketingConsent: (v: boolean) => void;
  /** Optional referral code: pre-filled (and shown open) from a `?ref=` link, typeable behind "Have a referral code?".
   *  Signup always passes both; the field is left out only where a test renders the form without them. */
  referralCode?: string;
  setReferralCode?: (v: string) => void;
  inputCls: string;
  labelCls: string;
  /** Called on "Create account" once the inline checks pass — the parent re-validates and creates the account. */
  onContinue: () => void | Promise<void>;
  /** True while the account is being created: the button says "Creating account…" and ignores taps. */
  loading?: boolean;
  /** Why the last "Create account" did not go through (a network or server refusal, the cooldown): shown in a box
   *  right above the button until the next try, never only a toast (audit 11-23). */
  formError?: string | null;
  /** A reason line (e.g. "Create an account to get alerts") in place of the default. */
  subtitle?: string;
  /** The page's security box (<TurnstileField>), placed right above "Create account" as on Login (A3-C1). */
  captchaSlot?: ReactNode;
  /** The password was refused (HIBP breach hit, or GoTrue weak_password) on "Create account" (AUD31-53): shown under
   *  the field, never as a toast. The parent clears it when the password changes. */
  serverPasswordError?: string | null;
}


export function SignupStep1({
  firstName,
  setFirstName,
  lastName,
  setLastName,
  email,
  setEmail,
  password,
  setPassword,
  serverPasswordError = null,
  showPassword,
  setShowPassword,
  acceptedPolicies,
  setAcceptedPolicies,
  ageConfirmed,
  setAgeConfirmed,
  marketingConsent,
  setMarketingConsent,
  referralCode = "",
  setReferralCode,
  inputCls,
  labelCls,
  onContinue,
  loading = false,
  formError = null,
  subtitle,
  captchaSlot,
}: SignupStep1Props) {
  // Signup-confusion 11-19: the switch's Log in side keeps a pending, same-site ?redirect=.
  const pendingRedirect = safeInternalRedirect(useSearchParams()[0].get("redirect"));
  // FTU-0145: a job's page keeps reason=apply across the tab (loginUrlFor).
  const loginHref = pendingRedirect ? loginUrlFor(pendingRedirect) : "/login";
  // The "Create account" button stays visually active even before the policies box is
  // checked — a disabled grey button is a dead end the user can't learn from.
  // Tapping it while unchecked shakes + highlights the agreement box instead,
  // pointing them at the one thing they still have to do. `nudgeKey` re-mounts
  // the animation so repeated taps replay the shake.
  const { lang, t } = useLanguage();
  // FTU-0004: an Apple/Google tap here that matched no account comes back here to be asked (ProtectedRoute sends it).
  const [accountChoice] = useState(() => {
    const back = signupChoiceWaiting() ? takeOAuthRedirectError() : null;
    return back?.choice ? { ...back.choice, provider: back.provider } : null;
  });
  const [nudgeKey, setNudgeKey] = useState(0);
  // Set once "Create account" is tapped — lets the email field surface a "required"
  // error even before the user has typed anything.
  const [attempted, setAttempted] = useState(false);
  // True while a hardware Caps Lock is engaged (web/desktop only; harmless
  // no-op on the iOS soft keyboard, which never reports the modifier).
  const [capsLockOn, setCapsLockOn] = useState(false);

  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Live field validity — mirrors the parent's validateAccountStep so the
  // form can gate inline (focus the first bad field) instead of firing a
  // stack of toasts on "Create account".
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  // Derived from the shared rule list, NOT re-implemented. This line used to
  // read `password.length >= 8 && /[A-Z]/ && /\d/` — three of the five rules
  // the parent (and the Supabase project) actually enforce — so it waved
  // through passwords it then had to reject with a toast. See PASSWORD_RULES.
  const passwordValid = unmetPasswordRules(password).length === 0;
  // The address the member said is right as typed ("Keep it"), so the typo
  // check stops asking about exactly that address.
  const [keptEmail, setKeptEmail] = useState<string | null>(null);
  const emailSuggestion = emailValid ? pendingEmailTypo(email, keptEmail) : null;
  const suggestedDomain = emailSuggestion ? emailSuggestion.slice(emailSuggestion.lastIndexOf("@") + 1) : "";
  const typedDomain = email.slice(email.lastIndexOf("@") + 1).trim();
  // Shared by the field border and the message below it, so a field can never
  // show one without the other.
  const emailError = (email.length > 0 && !emailValid) || (attempted && !email.trim());
  // Polish audit 11-27 #76: while typing, the rule checklist is the only feedback (it already ticks each part); the red
  // sentence and border appear once "Create account" was pressed with a rule unmet, or the server refused the password.
  const passwordError = (attempted && !passwordValid) || !!serverPasswordError;
  const firstNameError = attempted && !firstName.trim();
  const lastNameError = attempted && !lastName.trim();

  // signup-submit 11-23: a refusal of the password (breached, or the server's weak_password) puts the person on the
  // field that has to change, with its reason read out (aria-describedby).
  useEffect(() => {
    if (!serverPasswordError) return;
    passwordRef.current?.focus();
    passwordRef.current?.scrollIntoView?.({ block: "center" });
  }, [serverPasswordError]);

  const handleContinue = () => {
    if (loading) return;
    setAttempted(true);
    // HSU-14: the box is named on the first tap, with every other missing field, not in a second round.
    const agreed = acceptedPolicies && ageConfirmed;
    if (!agreed) setNudgeKey((k) => k + 1);
    // GRO-07: every field that stopped this tap, by name only.
    const stops: (SignupStop | false)[] = [
      !firstName.trim() && "firstName", !lastName.trim() && "lastName", !emailValid ? "email" : !!emailSuggestion && "emailTypo",
      (!passwordValid || !!serverPasswordError) && "password", !agreed && "terms",
    ];
    noteSignupStopped(stops.filter((s): s is SignupStop => s !== false));
    if (!firstName.trim()) {
      firstNameRef.current?.focus();
      return;
    }
    if (!lastName.trim()) {
      lastNameRef.current?.focus();
      return;
    }
    if (!emailValid) {
      emailRef.current?.focus();
      return;
    }
    // A likely typo (gmai.com, icloud.con) stops "Create account" until it is
    // answered: the confirmation email to a mistyped domain never arrives.
    if (emailSuggestion) {
      emailRef.current?.focus();
      return;
    }
    // The same refused password would only be refused again: it has to change first.
    if (!passwordValid || serverPasswordError) {
      passwordRef.current?.focus();
      return;
    }
    // "Create account" stays active even when the box is unchecked: the tap shook and outlined it above. `nudgeKey`
    // re-mounts the label so repeated taps replay the shake. Both the policies and the 18+ attestation are hard gates.
    if (!agreed) return;
    void onContinue();
  };

  // Enter walks the field chain (email → password → submit) so the form is
  // fully keyboard-drivable on web.
  const trackCaps = (e: KeyboardEvent<HTMLInputElement>) =>
    setCapsLockOn(e.getModifierState?.("CapsLock") ?? false);
  const onFirstNameKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      lastNameRef.current?.focus();
    }
  };
  const onLastNameKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      emailRef.current?.focus();
    }
  };
  const onEmailKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      passwordRef.current?.focus();
    }
  };
  const onPasswordKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    trackCaps(e);
    if (e.key === "Enter") {
      e.preventDefault();
      handleContinue();
    }
  };

  return (
    // Audit 11-30 Low #65: a real <form> (noValidate: every rule is named inline), so password managers see a sign-up
    // and offer to save the new password. Create account is its submit button and keeps its onClick: a submit (Enter
    // in a field) clicks the submit button, so handleContinue runs once either way and the page never reloads.
    <form className="space-y-5" noValidate onSubmit={(e) => e.preventDefault()} data-signup-form="">
      {/* Board 55 (2026-10-20): the same card as Log in (board 37): the ROUND H
          app icon, "Create your account" and one line, the fields (labels
          above, no placeholder text: the owner's 2026-08-22 label-only rule),
          the olive pill, ONE consent line, then "or" and the providers.
          "Create account" runs the parent's validation and creates the account
          here: there is no second screen (owner 11-23).
          Guard: src/test/signupBoard55.test.ts. */}
      <div className="flex flex-col items-center text-center gap-1.5" data-testid="signup-card-head">
        {/* The H (links home) with the back arrow at the card's top-left (owner 11-21, AuthCardMarkRow). */}
        <AuthCardMarkRow />
        {/* Polish audit 11-27 #4: the tab and the button already say "Create account"; the heading is for screen readers only. */}
        <h1 className="sr-only">{t("signup.title")}</h1>
        {/* Owner 11-30: the one line sits under the H and ABOVE the Log in / Create account tabs. */}
        <p className="text-ds-14 text-muted-foreground">{subtitle ?? t("signup.subtitle")}</p>
        {/* Signup-confusion 11-19: which form this is, right above the form (AuthModeTabs). */}
        <div className="w-full mt-3"><AuthModeTabs active="signup" loginHref={loginHref} email={email} names={{ firstName, lastName }} /></div>
      </div>

      <section className="space-y-3.5">
        {/* First and last name, side by side, both required (owner 2026-10-26,
            final sign-up ask: screen 1 is names, email, password and the Terms
            box). They moved here from the old second screen, which is gone (owner 11-23). */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2 min-w-0">
            <Label htmlFor="firstName" className={labelCls}>{t("signup.firstName")}</Label>
            <Input ref={firstNameRef} id="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} onKeyDown={onFirstNameKeyDown} required aria-required="true" autoComplete="given-name" autoCapitalize="words" enterKeyHint="next" aria-invalid={firstNameError} aria-describedby={firstNameError ? "signup-firstName-error" : undefined}
              className={`${inputCls} ${firstNameError ? "!border-destructive focus-visible:!border-destructive" : ""}`} />
            {firstNameError && (
              <p id="signup-firstName-error" role="alert" className="inline-flex items-center gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]">
                <X className="w-3.5 h-3.5" aria-hidden />
                {t("signup.firstNameMissing")}
              </p>
            )}
          </div>
          <div className="space-y-2 min-w-0">
            <Label htmlFor="lastName" className={labelCls}>{t("signup.lastName")}</Label>
            <Input ref={lastNameRef} id="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} onKeyDown={onLastNameKeyDown} required aria-required="true" autoComplete="family-name" autoCapitalize="words" enterKeyHint="next" aria-invalid={lastNameError} aria-describedby={lastNameError ? "signup-lastName-error" : undefined}
              className={`${inputCls} ${lastNameError ? "!border-destructive focus-visible:!border-destructive" : ""}`} />
            {lastNameError && (
              <p id="signup-lastName-error" role="alert" className="inline-flex items-center gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]">
                <X className="w-3.5 h-3.5" aria-hidden />
                {t("signup.lastNameMissing")}
              </p>
            )}
          </div>
        </div>
        <div className="space-y-2">
          {/* Single email field — confirm-email was removed since
              email-verification (the click-the-link step after signup)
              already catches typos. The double field was 2014-era
              friction that costs activations without preventing errors. */}
          <Label htmlFor="email" className={labelCls}>{t("login.email")}</Label>
          <div className="relative">
            <Input ref={emailRef} id="email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={onEmailKeyDown} required autoComplete="email" aria-invalid={emailError} aria-describedby={emailError ? "signup-email-error" : undefined}
              className={`${inputCls} ${emailValid ? "pr-10" : ""} ${emailError ? "!border-destructive focus-visible:!border-destructive" : ""}`} />
            {/* No green check over a likely typo: it read as "this is right". */}
            {emailValid && !emailSuggestion && (
              <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none" aria-hidden />
            )}
          </div>
          {/* No asterisks (board 55, the same as Log in): every field on this
              card is needed, and a missed one is named below it on "Create account". */}
          {/* The message accompanies the red border in BOTH failure shapes —
              a malformed address AND an untouched field after "Create account". The
              empty case used to paint the border with no words at all, which
              is a "something's wrong" with no path out. */}
          {emailError && (
            <p id="signup-email-error" role="alert" className="inline-flex items-center gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]">
              <X className="w-3.5 h-3.5" aria-hidden />
              {email.trim() ? t("login.emailInvalid") : t("login.emailMissing")}
            </p>
          )}
          {/* Owner 11-30: no "We may email once if you don't finish." line here. The one reminder to an unfinished sign-up
              (src/lib/signupLead.ts) is disclosed in the Privacy Policy's "Unfinished sign-up" paragraph instead. */}
          {emailSuggestion && (
            <div
              role={attempted ? "alert" : "status"}
              data-testid="signup-email-typo"
              className="rounded-ds-md px-3 py-2.5 space-y-2 text-ds-13 font-sans"
              style={{ background: "hsl(var(--bark) / 0.08)", color: "hsl(var(--ink-deep))" }}
            >
              <p>
                {t("signup.didYouMean")} <span className="font-semibold [overflow-wrap:anywhere]">{emailSuggestion}</span>{t("signup.didYouMeanEnd")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" className="rounded-full font-semibold" onClick={() => setEmail(emailSuggestion)}>
                  {t("signup.useDomain", { domain: suggestedDomain })}
                </Button>
                <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setKeptEmail(email)}>
                  {t("signup.keepDomain", { domain: typedDomain })}
                </Button>
              </div>
            </div>
          )}
        </div>
        <div className="space-y-2">
          {/* V-069 (visual audit 12-3): the one shared strength meter rides the label's row, so its reserved slot leaves
              no blank line between the rules and the referral toggle. Nothing moves when the first key is typed. */}
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="password" className={labelCls}>{t("login.password")}</Label>
            <div className="w-32 shrink-0" data-signup-strength=""><PasswordStrengthMeter password={password} refused={!!serverPasswordError} /></div>
          </div>
          <div className="relative">
            <Input ref={passwordRef} id="password" type={showPassword ? "text" : "password"} enterKeyHint="next" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={onPasswordKeyDown} onKeyUp={trackCaps} required minLength={PASSWORD_MIN_LENGTH} aria-invalid={passwordError} aria-describedby={passwordError ? "signup-password-error" : undefined}
              className={`${inputCls} pr-10 ${passwordError ? "!border-destructive focus-visible:!border-destructive" : ""}`} autoComplete="new-password" {...{ passwordrules: NEW_PASSWORD_RULES }} />
            <Button type="button" variant="ghost" size="iconCompact" onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")} className="absolute right-0 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground [&_svg]:size-4">
              {showPassword ? <EyeOff /> : <Eye />}
            </Button>
          </div>
          {capsLockOn && (
            <p className="inline-flex items-center gap-1 text-ds-11" style={{ color: "hsl(var(--alert-ink))" }}>
              <ArrowBigUp className="w-3.5 h-3.5" aria-hidden /> {t("signup.capsLock")}
            </p>
          )}
          {/* The message must cover BOTH failure modes the red border covers.
              It used to render only for `attempted && !password`, so an empty
              field said "Add a password" while a weak one — the far more
              common case — got the border, a focus jump and silence. The
              `passwordError` condition is the same boolean that paints the
              border, so the two can no longer disagree. */}
          {passwordError && (
            <p id="signup-password-error" role="alert" className="inline-flex items-start gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]">
              <X className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
              {serverPasswordError ?? (password.length >= PASSWORD_MIN_LENGTH ? passwordProblem(password) : password ? t("pw.finishRules") : t("signup.passwordMissing"))}
            </p>
          )}
          {/* F021 (owner UI audit 11-09): the rule shows under the field from the start; owner 11-30: only the parts still
              unmet, each gone once met. Audit 11-30 #2: after "Create account" the red line points at the list ("Finish the
              password rules below.") instead of repeating a rule the list already shows. */}
          <PasswordRuleList password={password} refused={!!serverPasswordError} />
        </div>
        {/* Collapsed by default so it costs nothing to the many who have none; open when a `?ref=` link brought one,
            so the person sees what will be sent. */}
        {setReferralCode && (
          <ReferralCodeField referralCode={referralCode} setReferralCode={setReferralCode} inputCls={inputCls} labelCls={labelCls} />
        )}
      </section>

      {/* ONE consent line (board 55): the 18+ attestation and the Terms, Rules
          and Privacy agreement are one box that records BOTH (acceptedPolicies
          and ageConfirmed, exactly as the two boxes did). "Create account" stays
          active while it is unticked: a tap shakes the line instead of a dead
          grey button. New tabs, not in-app links: /signup keeps no draft. */}
      <div className="space-y-0">
      <label
        key={nudgeKey}
        htmlFor="policies"
        className={`-mx-2 flex items-start gap-3 px-2 py-2 min-h-[44px] [@media(pointer:fine)]:min-h-0 rounded-ds-md cursor-pointer transition-colors ${nudgeKey > 0 && !(acceptedPolicies && ageConfirmed) ? "animate-attention-nudge" : ""}`}
        style={{
          border: nudgeKey > 0 && !(acceptedPolicies && ageConfirmed) ? "1px solid hsl(var(--alert) / 0.55)" : "1px solid transparent",
        }}
      >
        <Checkbox
          id="policies"
          aria-labelledby="policies-label"
          aria-invalid={nudgeKey > 0 && !(acceptedPolicies && ageConfirmed)}
          checked={acceptedPolicies && ageConfirmed}
          onCheckedChange={(checked) => {
            setAcceptedPolicies(checked === true);
            setAgeConfirmed(checked === true);
          }}
          className="mt-px shrink-0"
        />
        <span id="policies-label" className="text-ds-13 leading-snug font-sans text-muted-foreground">
          {t("signup.agreeLead")}{" "}
          <a href="/terms" target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="tap-44 font-semibold underline text-primary">{t("signup.terms")}</a>,{" "}
          <a href="/rules" target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="tap-44 font-semibold underline text-primary">{t("signup.rules")}</a> {t("signup.and")}{" "}
          <a href="/privacy" target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="tap-44 font-semibold underline text-primary">{t("signup.privacy")}</a>.
          {/* Terms, Rules and Privacy are not translated: a Spanish reader is told they open in English. */}
          {lang === "es" && <span className="block mt-0.5" data-testid="legal-in-english">{t("lang.legalInEnglish")}</span>}
        </span>
      </label>

      {/* F022 (owner UI audit 11-09): "Create account" with the box unticked showed no words on it (every other field names
          what is missing). The message is SHOWN right under that box (HSU-14: it sat under the optional email box, which then read as the required one), in the same error style as the fields, and is
          still the alert a screen reader hears. Keyed on nudgeKey so a repeat tap re-announces. */}
      <p
        key={`consent-alert-${nudgeKey}`}
        role="alert"
        data-consent-error=""
        className={nudgeKey > 0 && !(acceptedPolicies && ageConfirmed) ? "mt-1.5 flex items-start gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]" : "sr-only"}
      >
        {nudgeKey > 0 && !(acceptedPolicies && ageConfirmed) ? (
          <>
            <X className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
            {t("signup.consentNeeded")}
          </>
        ) : ""}
      </p>

      {/* Marketing email opt-in: optional, UNCHECKED by default, persisted to
          profiles.marketing_consent so send-marketing-blast filters honestly. */}
      <label
        htmlFor="marketing-consent"
        className="flex items-start gap-3 px-0 py-2 min-h-[44px] [@media(pointer:fine)]:min-h-0 rounded-ds-md cursor-pointer"
      >
        <Checkbox
          id="marketing-consent"
          aria-labelledby="marketing-consent-label"
          checked={marketingConsent}
          onCheckedChange={(checked) => setMarketingConsent(checked === true)}
          className="mt-px shrink-0"
        />
        <span id="marketing-consent-label" className="text-ds-13 leading-snug font-sans text-muted-foreground">
          {t("signup.marketing")}
        </span>
      </label>

      </div>

      {/* "Create account" sits BELOW the consent (Q2256 / audit #44, owner 2026-10-21:
          keep the one combined Terms + 18+ box, read before the action). */}
      {captchaSlot}
      {formError && (
        <p role="alert" data-signup-form-error="" className="flex items-start gap-1.5 rounded-ds-md px-3 py-2.5 text-ds-13 font-sans text-[hsl(var(--destructive-ink))]" style={{ background: "hsl(var(--destructive) / 0.08)" }}>
          <X className="w-4 h-4 shrink-0 mt-px" aria-hidden />
          <span>{formError}</span>
        </p>
      )}
      <Button
        variant="primary"
        className="w-full rounded-full"
        size="authMain"
        onClick={handleContinue}
        type="submit"
        disabled={loading}
        aria-busy={loading}
        data-testid="signup-create-account"
      >
        {loading ? t("signup.creating") : t("signup.create")}
      </Button>
      {/* Exec review 12-07 E11: say what happens after "Create account" (the confirm email), before it is tapped.
          Under the email button only, above "or": Apple and Google sign-ups get no confirm email. */}
      <p className="-mt-2 text-center text-ds-13 text-muted-foreground" data-testid="signup-next-step">{t("signup.nextStep")}</p>

      {SOCIAL_SIGN_IN_ENABLED && (
        <>
          <OrRule />
          <SocialAuthButtons intent="signup" initialChoice={accountChoice} />
        </>
      )}

      {/* Polish audit 11-27 #4: no "Already have an account? Log in" line: the Log in tab at the top covers it. */}
    </form>
  );
}
