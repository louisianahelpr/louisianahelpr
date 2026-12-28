import { t, useLanguage } from "@/lib/i18n/language";
// Audit 11-30 High #1: Reset password was all English with no language switch. English stays inline; wl() gives the
// Spanish (enFrontDoor.ts / esFrontDoor.ts), and useLanguage() re-renders the card when it arrives or changes.
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { LanguageToggle } from "@/components/LanguageToggle";
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Check, X, Eye, EyeOff } from "lucide-react";
import AuthShell from "@/components/auth/AuthShell";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { signOutOtherDevices } from "@/lib/authSignOutOthers";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { authConnectionTrouble, isAuthNetworkFailure, isWeakPasswordError, resetPasswordError, weakPasswordWords } from "@/lib/authErrors";
import { cameFromEmailLink } from "@/lib/recoveryLink";
import { owesTwoStep } from "@/lib/twoStep";
import { giveTwoStepCode } from "@/lib/twoStepCode";
import "@/lib/i18n/enScreens"; // registers the two-step words
import {
  learnPasswordRules,
  passwordProblem,
  unmetPasswordRules,
  PASSWORD_MIN_LENGTH,
  NEW_PASSWORD_RULES,
} from "./signup/signupHelpers";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { PasswordRuleList } from "@/components/auth/PasswordRuleList";
import { recoveryTokenHash } from "@/lib/recoveryLink";
import { spendLinkSecret } from "@/lib/linkSecrets";
import { useHeldLink } from "@/pages/auth/useHeldLink";


// How long a recovery fragment may take to become a session before the link
// is treated as dead (OA-014). Token exchange is one round trip.
const LINK_VERIFY_TIMEOUT_MS = 8000;
// FTU-0016: long enough to read that the app still needs the new password.
const DONE_REDIRECT_MS = 4000;
// V-075: someone who opened this page with no link gets the email box itself.
const ForgotPassword = lazy(() => import("./ForgotPassword"));

/** SEQ-01: the link's token, taken out of the address before the page ran. A second link (in the app) starts over. */
const ResetPassword = () => {
  const link = useHeldLink("auth");
  const tokenHash = recoveryTokenHash(link ?? window.location.search);
  return <ResetPasswordForm key={tokenHash ?? "none"} linkToken={tokenHash} />;
};

const ResetPasswordForm = ({ linkToken }: { linkToken: string | null }) => {
  // usePageMeta, not usePageTitle: this was the one funnel page shipping a
  // bare <title> with no description/canonical/OG, so a shared or indexed
  // reset link had no card and no canonical. Matches ForgotPassword.
  // Q401a: the same table api/share.ts serves pre-JS (src/lib/publicPageMeta.mjs), noindex included.
  usePageMeta(NOINDEX_PAGE_META["/reset-password"]);
  const navigate = useNavigate();
  useLanguage();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // One control reveals BOTH fields. This screen asks for the same secret
  // twice, so seeing them together is how a user actually checks they match —
  // and it was the only password field in the funnel with no reveal at all.
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [verifying, setVerifying] = useState(false);
  // V-075: no fragment and no code in the address, so no reset link was followed.
  // FTU-0017: the scanner-safe reset link (auth-email-hook) opens this page as ?token_hash=<hash>&type=recovery. A GET
  // only draws "Continue"; the member's own tap spends the one-time token (verifyOtp), so a mail scanner's pre-fetch
  // can no longer burn it. Read once at mount.
  const [tokenHash] = useState(linkToken);
  // While the link's token is unclaimed, an already signed-in browser's session must not unlock the form (FTU-0026):
  // only the claim below does.
  const claimPendingRef = useRef(tokenHash !== null);
  const [claiming, setClaiming] = useState(false);
  const [noLink] = useState(() => !window.location.hash && !new URLSearchParams(window.location.search).has("code") && tokenHash === null);
  // The success state is RENDERED, not implied.
  //
  // This screen used to do nothing at all on success: no toast, no copy, no
  // state change — just `setTimeout(navigate("/home"), 800)`. The comment
  // beside it claimed that was "confirmation without making the user stare at a
  // toast", but nothing was ever drawn, so the only feedback a person got for
  // changing their password was the screen vanishing. Measured 2026-09-01: 400 ms
  // after submit the form still read "Update password" with both fields filled,
  // and the URL was already /home. Changing a password is a security
  // action — the one class of action that must leave visible evidence it worked.
  //
  // Shape is lifted from the canonical sibling, ForgotPassword's `sent` state
  // (tinted 64px disc → `text-page-title` h2 → ds-13 body → primary button), so
  // the two halves of the reset flow confirm themselves the same way.
  const [othersSignedOut, setOthersSignedOut] = useState(true);
  const [done, setDone] = useState(false);
  // When a link is invalid/expired/used, Supabase forwards `error=`,
  // `error_description=` in the URL hash and we surface the specific
  // case below. Null = no explicit error → treat as "no token / bare visit".
  const [linkError, setLinkError] = useState<"expired" | "used" | null>(null);
  // FTU-0026 / FTU-0029 (audit 12-3): the signed-in account's email, for the "logged in as" line under a dead link and
  // the hidden username field password managers read.
  const [sessionEmail, setSessionEmail] = useState("");
  // SEC-05: a member with two-step on proves it here too; the auth server refuses the new password without the code.
  const [codeOwed, setCodeOwed] = useState(false);
  const [code, setCode] = useState("");
  // Holds the id of the post-success redirect timer so we can cancel it if
  // the user navigates away within the 1.5 s window — prevents a "navigate
  // on unmounted component" warning and a phantom navigation to /home.
  const redirectTidRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTidRef.current !== null) {
        window.clearTimeout(redirectTidRef.current);
      }
    };
  }, []);

  // Derived from the SHARED rule list, not re-implemented. This line used to
  // read `length >= 8 && /[A-Z]/ && /[0-9]/` — three rules, one of them the
  // wrong number — while the Supabase project enforced five (12 characters,
  // lower, upper, digit, symbol). So this screen graded `CoworkQA2026x` as
  // valid, drew the green tick, let the button enable, and the server answered
  // 422. See PASSWORD_RULES in signupHelpers for the probe that establishes
  // the real policy; the signup form reads the same list, so the two halves of
  // the funnel can no longer state different rules.
  const passwordValid = unmetPasswordRules(password).length === 0;
  const confirmValid = confirm.length > 0 && confirm === password && passwordValid;
  // Set only from a REJECTION — a server 422 or our own pre-flight — and shown
  // inline under the field. A toast alone is not enough here: it is gone in
  // four seconds, and the thing it is describing is still on screen.
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The server said no to the password still in the field: no tick, no "Strong", no "long enough" (HSU-01).
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    // OA-014: the fragment is a claim, not a session. `type=recovery` used to
    // unlock the form on its own, so a stale or hand-typed fragment showed a
    // form whose submit could only fail ("Auth session missing"). Now it only
    // means "a link is being checked": the form waits for the session the
    // client builds from the token, and if none arrives the link is dead.
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    let verifyTid: number | null = null;
    if (hashParams.get("type") === "recovery" && !hashParams.get("error")) {
      setVerifying(true);
      verifyTid = window.setTimeout(() => {
        setVerifying(false);
        setLinkError((cur) => cur ?? "expired");
      }, LINK_VERIFY_TIMEOUT_MS);
    }
    const settled = () => {
      if (verifyTid !== null) window.clearTimeout(verifyTid);
      setVerifying(false);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (claimPendingRef.current || (event === "SIGNED_IN" && !cameFromEmailLink(session?.access_token))) return;
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        setSessionEmail(session?.user?.email ?? "");
        setCodeOwed(owesTwoStep(session));
        setReady(true);
        settled();
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      // HSU-10: only the session itself can say an email link was used lately. The address cannot: anyone holding an
      // unlocked phone can type "#x" or "?code=x" after it.
      if (session && !claimPendingRef.current && cameFromEmailLink(session.access_token)) {
        setSessionEmail(session.user?.email ?? "");
        setCodeOwed(owesTwoStep(session));
        setReady(true);
        settled();
      }
    });

    // Distinguish the three "not ready" cases when possible so the user
    // sees a specific message instead of the generic "please use the
    // link from your email" that reads the same for an expired link, an
    // already-used link, and a bare visit with no token at all.
    //   * Supabase appends `error=access_denied` +
    //     `error_description=Email link is invalid or has expired` on an
    //     expired OR used link — ONE description for both, so GoTrue does not
    //     let us tell them apart and the /expired/ test below always wins
    //     (OA-016). The "used" branch only fires if GoTrue ever sends a
    //     description without "expired"; the expired copy already says links
    //     are single-use and time-limited, so the user loses nothing.
    //   * A truly empty hash means the user hit /reset-password without
    //     following a link at all → the "please use your email" copy.
    const err = hashParams.get("error");
    const errDesc = hashParams.get("error_description") ?? "";
    if (err === "access_denied") {
      if (/expired/i.test(errDesc)) {
        setLinkError("expired");
      } else if (/invalid|used/i.test(errDesc)) {
        setLinkError("used");
      } else {
        setLinkError("expired"); // safe default when Supabase widens the copy
      }
    }

    return () => {
      subscription.unsubscribe();
      if (verifyTid !== null) window.clearTimeout(verifyTid);
    };
  }, []);

  // One id for every failure this form can raise, so a second and third tap
  // REPLACE the message instead of stacking copies of it. QA watched the same
  // toast pile up three deep, which reads as three different things going
  // wrong rather than one thing going wrong three times.
  const ERROR_TOAST_ID = "reset-password-error";

  const fail = (message: string) => {
    setSubmitError(message);
    toast.error(message, { id: ERROR_TOAST_ID });
  };

  // FTU-0017: the member's tap spends the scanner-safe link's token. A dead token is the same "expired" panel the
  // fragment link shows.
  const claimLink = async () => {
    if (!tokenHash || claiming) return;
    setClaiming(true);
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    setClaiming(false);
    // The request never reached the server, so the token is still good: keep it for the next tap or a refresh.
    if (error && isAuthNetworkFailure(error)) {
      toast.error(authConnectionTrouble());
      return;
    }
    // The token is spent (or dead) either way: forget it, and drop it from the address bar if it is there.
    spendLinkSecret("auth");
    window.history.replaceState(null, "", window.location.pathname);
    if (error || !data?.session) {
      setLinkError(/used|invalid/i.test(error?.message ?? "") && !/expired/i.test(error?.message ?? "") ? "used" : "expired");
      return;
    }
    claimPendingRef.current = false;
    setSessionEmail(data.session.user?.email ?? "");
    setCodeOwed(owesTwoStep(data.session));
    setReady(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setRefused(false);
    if (password !== confirm) { fail(wl("fd.reset.noMatchStop", "Passwords don’t match.")); return; }
    // One sentence naming everything still missing, from the shared rule list
    // — not four hand-written checks that between them covered three of the
    // five rules and used the wrong length for one of those.
    const problem = passwordProblem(password);
    if (problem) { fail(problem); return; }
    if (codeOwed && code.length !== 6) { fail(t("twoStep.codeHelp")); return; }
    setLoading(true);
    if (codeOwed) {
      const codeError = await giveTwoStepCode(code);
      if (codeError) {
        setLoading(false);
        fail(isAuthNetworkFailure(codeError) ? authConnectionTrouble() : t("login.mfaWrongCode"));
        return;
      }
      setCodeOwed(false);
    }
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      // The server's reason must reach the user. It did not: this called
      // `friendlyAuthError`, whose fallback is "Couldn't sign you in — give it
      // another try?", so a 422 `weak_password` about the password just typed
      // was reported as a failed sign-in on a screen where the sign-in had
      // already succeeded.
      if (isWeakPasswordError(error)) {
        // Our own rules passed it, so the project's policy asks for more (or the password is a known leaked one). The
        // rules it names join the page's own (HSU-01), and the line says exactly what this password lacks. Walk 12-1
        // #223: a breached ("pwned") one is named by weakPasswordWords.
        learnPasswordRules(error);
        setRefused(true);
        fail(passwordProblem(password) ?? weakPasswordWords(error));
      } else {
        fail(resetPasswordError(error.message));
      }
    } else {
      // updateUser leaves the recovery session live, which is effectively
      // already signed in — so route straight to /home instead of
      // bouncing through /login. The confirmation panel below renders FIRST and
      // is announced (role="status"), and the hand-off is long enough to read
      // rather than the old 800ms flicker. The panel's own button goes to the
      // same place, so nobody has to wait out the timer.
      // OA-006: the success copy promises other devices must re-authenticate,
      // and GoTrue does not revoke them on a password change by itself. Revoke
      // every other session here; if that fails, the copy says so instead.
      // The recovery token is spent, so drop it from the URL (history, logs,
      // a shoulder-surfed address bar).
      setOthersSignedOut(await signOutOtherDevices());
      window.history.replaceState(null, "", window.location.pathname);
      setSubmitError(null);
      // Walk 12-1 #223: the last try's red toast stayed up over "Password updated."
      toast.dismiss(ERROR_TOAST_ID);
      setDone(true);
      redirectTidRef.current = window.setTimeout(() => navigate("/home", { replace: true }), DONE_REDIRECT_MS);
    }
  };

  if (noLink && !ready && !verifying && !linkError && !done) {
    return <Suspense fallback={null}><ForgotPassword /></Suspense>;
  }

  // Login's exact shell (owner, V4): `noWebChrome` drops the marketing Navbar
  // + Footer this screen used to carry, `centerColumn` centres the column and
  // keeps the ambient brand wash that used to ride on `desktopBrandPanel`.
  // Dropping the brand pane also removes the second, pinned top-left chevron it
  // rendered at lg+ beside the title row's own — the same stacked-arrow defect
  // /forgot-password showed.
  return (
    // Spec v2 rebuild (audit 2026-10-21): /login's centered card — H mark and
    // one sentence-case heading inside the card, no Title Case [back] [title]
    // row above it. The way back is the "Back to log in" link at the foot.
    <AuthShell hideHeader hideBack centerColumn maxWidth="sm" noWebChrome>
      {/* role="status" on the whole card once done, so the announcement
          carries the heading ("Password updated.") as well as the detail. */}
      <div className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-6" role={done ? "status" : undefined} aria-live={done ? "polite" : undefined}>
        {/* Design audit r3 #47: with no usable link the page's only action is to request one, so it is titled like
            /forgot-password and that button is the primary (was "Set a new password" over an outline button). */}
        <AuthCardHead testId="reset-card-head" title={done ? wl("fd.reset.done", "Password updated.") : (ready && !linkError) || verifying || (tokenHash && !linkError) ? wl("fd.reset.setNew", "Set a new password") : wl("fd.reset.title", "Reset your password")} />
        {done ? (
          /* role="status" + aria-live: a screen-reader user gets the same
             evidence a sighted one does. Without it the panel is silent
             exactly the way the old no-op was. */
          <div className="text-center space-y-4">
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {wl("fd.reset.doneBody", "Your new password is set, and you’re logged in on this website. Using the Louisiana Helpr app? Open it and log in with your new password.")}
            </p>
            <p className="text-ds-11 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {othersSignedOut
                ? wl("fd.reset.othersOut", "Anywhere else you were signed in will ask for the new password next time.")
                : wl("fd.reset.othersNotOut", "We couldn\u2019t log out your other devices. Use \u201cLog out of all devices\u201d in You \u203a Settings \u203a Account and security.")}
            </p>
            <Button
              variant="primary"
              type="button"
              size="authMain"
              className="w-full rounded-full"
              onClick={() => {
                if (redirectTidRef.current !== null) window.clearTimeout(redirectTidRef.current);
                navigate("/home", { replace: true });
              }}
            >
              {t("nav.goHome")}
            </Button>
          </div>
        ) : tokenHash && claimPendingRef.current && !linkError ? (
          <div className="text-center space-y-4" data-reset-continue="">
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {wl("fd.reset.continueBody", "Tap the button to set a new password for your account.")}
            </p>
            <Button variant="primary" type="button" size="authMain" className="w-full rounded-full" disabled={claiming} onClick={claimLink}>
              {claiming ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {wl("fd.reset.checking", "Checking your reset link…")}</> : wl("fd.reset.continue", "Continue to set a new password")}
            </Button>
          </div>
        ) : !ready && verifying ? (
          <p role="status" className="text-center font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wl("fd.reset.checking", "Checking your reset link…")}
          </p>
        ) : !ready || linkError ? (
          // FTU-0026: a dead link shows this panel even when the browser is signed in, so the form never changes
          // the password of whoever happens to be signed in.
          <div className="text-center space-y-4">
            {/* Design audit areas 11-18 #18: plain sentences, no em dash. */}
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {linkError === "expired"
                ? wl("fd.reset.expired", "This password-reset link has expired. Reset links work once and only for a short time. Request a new one below.")
                : linkError === "used"
                  ? wl("fd.reset.used", "This password-reset link has already been used. Request a new one if you still need to change your password.")
                  : wl("fd.reset.openLink", "Open the reset link from your email, or request a new one.")}
            </p>
            {ready && linkError && sessionEmail ? (
              <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-reset-signed-in-as="">
                {wl("fd.reset.signedInAs", "You’re logged in as {email}. To change this account’s password, use You › Settings › Account and security.").replace("{email}", sessionEmail)}
              </p>
            ) : null}
            {/* Button asChild, not <Link><Button>: a button inside an anchor
                is two nested interactive elements, and the inline <a> took
                the space-y-4 margin, so the link sat flush against the
                paragraph above it (0px, Q179). Guard:
                src/test/noButtonInsideLink.test.ts. */}
            <Button asChild variant="primary" size="authMain" className="w-full rounded-full">
              <Link to="/forgot-password">
                {linkError ? wl("fd.reset.requestNew", "Request a new reset link") : wl("fd.reset.request", "Request a reset link")}
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* FTU-0029 (3): password managers tie the new password to this account. */}
            <Input type="email" name="username" autoComplete="username" value={sessionEmail} readOnly hidden className="hidden" data-reset-username="" />
            {/* noValidate (app audit A3-L3, 2026-10-29): the browser's own
                "Please fill out this field" bubble answered an empty or short
                password before handleSubmit ran, so this screen never showed
                its inline error the way sign-up does. Every rule is checked in
                handleSubmit and named inline (submitError). */}
            <div className="space-y-2">
              <Label htmlFor="password" className="text-ds-13 font-sans font-medium">{wl("fd.reset.newPassword", "New password")}</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  // No placeholder — a row of bullets mimics a FILLED password
                  // field. Worse here than on sign-in: this screen asks the user
                  // to type a NEW password twice, so a field that looks
                  // pre-populated invites them to skip it. The "New password"
                  // label above already names the field. (Matches Login.tsx.)
                  value={password}
                  // Editing the field retires the last rejection. Leaving it up
                  // would have the screen still asserting a problem with a
                  // password the user has since replaced.
                  onChange={(e) => { setPassword(e.target.value); setSubmitError(null); setRefused(false); }}
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  autoComplete="new-password"
                  {...{ passwordrules: NEW_PASSWORD_RULES }}
                  aria-invalid={submitError ? true : undefined}
                  aria-describedby={submitError ? "reset-password-error" : undefined}
                  className={`${passwordValid && !refused ? "pr-20" : "pr-11"} rounded-ds-md bg-white/60 dark:bg-white/5 border-[hsl(var(--bark)/0.28)] dark:border-white/15 shadow-[inset_0_1px_2px_hsl(var(--ink-deep)/0.05)] placeholder:text-[hsl(var(--olivewood)/0.8)]`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? wl("fd.reset.hide", "Hide password") : wl("fd.reset.show", "Show password")}
                  className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                {passwordValid && !refused && (
                  <Check className="absolute right-10 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none" aria-hidden />
                )}
              </div>
              {/* F021 follow-up (owner UI audit 11-09, the lead's call): the same up-front rule list as Sign up, one
                  tick per part as it is met. passwordProblem() still names exactly what is missing, inline, after
                  "Update password". */}
              <PasswordRuleList password={password} refused={refused} />
              {/* The one shared strength meter (also on Sign up step 1). */}
              <PasswordStrengthMeter password={password} refused={refused} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm" className="text-ds-13 font-sans font-medium">{wl("fd.reset.confirm", "Confirm password")}</Label>
              <div className="relative">
                <Input
                  id="confirm"
                  type={showPassword ? "text" : "password"}
                  // Same reason as the field above — the "Confirm password"
                  // label names it; bullets would only imply it's already filled.
                  value={confirm}
                  onChange={(e) => { setConfirm(e.target.value); setSubmitError(null); }}
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  autoComplete="new-password"
                  {...{ passwordrules: NEW_PASSWORD_RULES }}
                  className={`${confirmValid ? "pr-10" : ""} rounded-ds-md bg-white/60 dark:bg-white/5 border-[hsl(var(--bark)/0.28)] dark:border-white/15 shadow-[inset_0_1px_2px_hsl(var(--ink-deep)/0.05)] placeholder:text-[hsl(var(--olivewood)/0.8)]`}
                />
                {confirmValid && (
                  <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none" aria-hidden />
                )}
              </div>
              {/* Live match indicator — positive feedback when they
                  match, error when they diverge. The green check is
                  already in the input itself; this is the secondary
                  status line so the reason for the disabled submit is
                  unambiguous. */}
              {confirm.length > 0 && (
                // Walk 12-1 #223: "Passwords match" only once the password itself passes the rules.
                confirm === password ? (passwordProblem(password) ? null :
                  <p
                    className="inline-flex items-center gap-1 text-ds-13"
                    style={{ color: "hsl(var(--primary))" }}
                  >
                    <Check className="w-3 h-3" aria-hidden /> {wl("fd.reset.match", "Passwords match")}
                  </p>
                ) : (
                  <p
                    className="inline-flex items-center gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]"
                    role="alert"
                  >
                    <X className="w-3 h-3" aria-hidden /> {wl("fd.reset.noMatch", "Passwords don’t match")}
                  </p>
                )
              )}
            </div>
            {codeOwed && (
              <div className="space-y-2" data-reset-two-step="">
                <Label htmlFor="reset-mfa-code" className="text-ds-13 font-sans font-medium">{t("login.mfaCode")}</Label>
                <Input
                  id="reset-mfa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setSubmitError(null); }}
                  aria-describedby="reset-mfa-help"
                  className="tracking-[0.3em] text-center font-mono rounded-ds-md bg-white/60 dark:bg-white/5 border-[hsl(var(--bark)/0.28)] dark:border-white/15"
                />
                <p id="reset-mfa-help" className="text-ds-13 text-muted-foreground">{t("twoStep.codeHelp")}</p>
              </div>
            )}
            {/* The rejection, in the form, where the field it is about still
                is. The only channel this failure had was a toast, and a toast
                is gone in four seconds — so a user who looked away saw a
                button that did nothing at all. `role="alert"` announces it. */}
            {submitError && (
              <p
                id="reset-password-error"
                role="alert"
                className="inline-flex items-start gap-1 text-ds-13 text-[hsl(var(--destructive-ink))]"
              >
                <X className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
                {submitError}
              </p>
            )}
            <Button
              variant="primary"
              type="submit"
              className="w-full rounded-full"
              size="authMain"
              disabled={loading}
            >
              {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {wl("fd.reset.updating", "Updating…")}</> : wl("fd.reset.update", "Update password")}
            </Button>
          </form>
        )}
        {!done && (
          <p className="text-center text-ds-13 text-muted-foreground">
            <Link to="/login" className="font-bold inline-flex items-center min-h-11 px-2" style={{ color: "hsl(var(--bark))" }}>
              {wl("fd.reset.back", "Back to log in")}
            </Link>
          </p>
        )}
      </div>
      {/* Audit 11-30 High #1 / Medium #13: English / Español under the card, as on Log in, Sign up and Forgot. */}
      <div className="flex justify-center pt-3" data-reset-language="">
        <LanguageToggle />
      </div>
    </AuthShell>
  );
};

export default ResetPassword;
