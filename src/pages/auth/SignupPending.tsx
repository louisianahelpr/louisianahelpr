import { useEffect, useRef, useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AuthShell from "@/components/auth/AuthShell";
import { LanguageToggle } from "@/components/LanguageToggle";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { TurnstileField, type TurnstileHandle } from "@/components/auth/TurnstileField";
import { isCaptchaError } from "@/lib/turnstile";
import { runWithCaptcha } from "@/hooks/useCaptcha";
import { AUTH_RATE_LIMIT_MESSAGE, authConnectionTrouble, isAuthNetworkFailure, recognizedAuthError } from "@/lib/authErrors";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { getSignupConfirmRedirect, isInNativeApp, isPhoneBrowser } from "@/lib/authRedirects";
import { peekJobIntent, peekSignupRedirectItem, peekSignupRedirectJob, postAuthDestination } from "@/lib/jobIntent";
import { peekSignupResume } from "@/lib/signupResume";
import { report } from "@/lib/errorLogger";
import { confirmConsequential } from "@/lib/toastPolicy";
import { PENDING_SIGNUP_EMAIL_SESSION_KEY, clearPendingSignup, forgetPendingAddress, readPendingSignup } from "@/lib/pendingSignup";
import "@/lib/i18n/enVerify";
import { useLanguage } from "@/lib/i18n/language";
// Audit 11-30 High #1: the card stayed English in Spanish. English stays inline; wl() gives the Spanish (enFrontDoor.ts /
// esFrontDoor.ts) once that dictionary is in, and useLanguage() above re-renders the card when it arrives.
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useAgeGate } from "@/hooks/useAgeGate";
import { Button } from "@/components/ui/button";
import { holdLinkSecrets, spendLinkSecret } from "@/lib/linkSecrets";
import { useHeldLink } from "@/pages/auth/useHeldLink";
import { ConfirmLinkPanel } from "./signupPending/ConfirmLinkPanel";
import { OpenMailButton } from "./signupPending/OpenMailButton";
import { PendingCodeBox } from "./signupPending/PendingCodeBox";
import { AskForAddress, BouncedNote, PendingNote, type PendingNoteKind } from "./signupPending/PendingNote";
import { useSignupBounced } from "./signupPending/useSignupBounced";
import { CONFIRM_LINK_RESUME_PATHS, confirmLinkFromApp, confirmLinkItem, confirmLinkJob, confirmLinkResume, readConfirmLink } from "../../../supabase/functions/_shared/confirmLink";

// How long to disable the resend button after each send. Supabase's own
// rate limit is at least this strict on the server; this just sets user
// expectations so they don't spam-tap and burn through the server cap.
const RESEND_COOLDOWN_S = 60;
// How often we poll the auth state for an email-arrived check. 5s
// matches the brief and is gentle enough that an inbox tab open in the
// background doesn't burn battery.
const VERIFY_POLL_INTERVAL_MS = 5000;
// How often, at most, a signed-in but unconfirmed session is re-issued so a
// confirmation made on another device reaches this tab (Q193).
const REFRESH_INTERVAL_MS = 15000;
// Survives a reload of this screen; cleared once verification lands.
const PENDING_EMAIL_KEY = PENDING_SIGNUP_EMAIL_SESSION_KEY;

const SignupPending = () => {
  // The only routed page that set no title. It therefore kept whatever the
  // tab already said — index.html's landing marketing title on a cold load,
  // or the previous route's title — so the tab, the history entry and any
  // bookmark all failed to name the page. That matters more here than on
  // most screens: this page explicitly tells you to leave it open and go
  // check your email, so the user comes back to a tab strip and has to pick
  // it out. It is also the moment a screen reader should announce where the
  // user landed after submitting the signup form.
  // Q401a: the same table api/share.ts serves pre-JS (src/lib/publicPageMeta.mjs), noindex included.
  usePageMeta(NOINDEX_PAGE_META["/signup-pending"]);

  const location = useLocation();
  const navigate = useNavigate();
  const heldLink = useHeldLink("auth");
  const { t: tv } = useLanguage();
  // FTU-1572: a sign-up made in the app has its confirm link open here in Safari (the AASA excludes this page). Once
  // the account is confirmed, this browser sends the person back to the app instead of on into the website.
  const [backToApp, setBackToApp] = useState(false);
  // Only on a phone's browser: on a computer the helpr:// link does nothing, so that sign-up goes on to /home as before.
  const sendBackToApp = () => confirmLinkFromApp(location.search) && isPhoneBrowser();
  // FTU-0141: a confirm link that names a guest's kept post or listing (?resume=post|sell) opens its screen, which
  // says where the post is when this browser doesn't have it. Otherwise Home, as before.
  const confirmedFallback = () => {
    const resume = confirmLinkResume(location.search);
    return resume ? CONFIRM_LINK_RESUME_PATHS[resume] : "/home";
  };
  // FTU-0141: this browser holds a guest's kept post or listing: step 2 says to come back here.
  const keptHere = peekSignupResume();
  // FTU-0166: the job this sign-up started from (the same reads the resend's confirm link uses).
  const pendingJob = peekJobIntent() ?? peekSignupRedirectJob() ?? confirmLinkJob(location.search);
  // FTUD-5 (12-11): the Declutter item this sign-up started from (Buy now / Make offer / Ask). Its page opens for a
  // guest, so "Back to the item" leads the while-you-wait row instead of job links, and "Start a post" steps aside.
  const pendingItem = peekSignupRedirectItem() ?? confirmLinkItem(location.search);
  // Q1586(c): Start a post opens /post-job (a pending member with a saved birthday under 18 gets the line instead).
  const { underAge: ageUnder, explain: explainAge, gatedProps: ageGatedProps } = useAgeGate();
  // The address arrives in router state (Signup does navigate(..., { state }))
  // which lives in the history entry and is LOST on reload — and "keep this
  // page open" makes reloading a very natural thing to do while waiting. Mirror
  // it into sessionStorage so a refresh, or coming back to the tab, still knows
  // who we're waiting on. sessionStorage (not local) so it dies with the tab
  // rather than lingering on a shared machine.
  const [waiting] = useState(() => readPendingSignup());
  const routerEmail: string = (location.state as { email?: string } | null)?.email ?? "";
  // Third source (Q193): ProtectedRoute sends EVERY signed-in, unconfirmed
  // account here from any protected route, with no router state and often a
  // fresh tab (no sessionStorage). The signed-in session knows the address, so
  // the poll below fills it in — this page must never say "your email" to
  // someone whose address we are holding.
  const [prefillEmail, setPrefillEmail] = useState<string>(() => {
    if (routerEmail) {
      try {
        sessionStorage.setItem(PENDING_EMAIL_KEY, routerEmail);
      } catch {
        // Silent by design: this is a refresh convenience (see above). Failing
        // to remember the address only means the field is empty after a
        // reload; the router state still carried it on this render.
      }
      return routerEmail;
    }
    try {
      // HSU-21: then this device's own record: a new tab said "your email" and offered no Resend.
      return sessionStorage.getItem(PENDING_EMAIL_KEY) || waiting?.email || "";
    } catch {
      // Silent by design: an unreadable record just means we cannot prefill
      // the address, which is a blank field, not a broken screen.
      return waiting?.email ?? "";
    }
  });
  // HSU-11: the new account's email came back undelivered, so nothing will ever arrive at this address.
  // The id counts only with its own address: a bounce is never said about a different one that is on screen.
  const shown = prefillEmail.trim().toLowerCase();
  const newUserId = shown === routerEmail.trim().toLowerCase() ? (location.state as { userId?: string } | null)?.userId
    : shown === waiting?.email.toLowerCase() ? waiting.userId : undefined;
  const bounced = useSignupBounced(newUserId, prefillEmail);
  const note = (location.state as { note?: PendingNoteKind } | null)?.note;
  const [resending, setResending] = useState(false);
  // AUD31-57 sibling: the ID-check promise below shows only while the identity_check switch is on.
  const turnstileRef = useRef<TurnstileHandle>(null);
  const [resent, setResent] = useState(false);
  const [sends, setSends] = useState(0);
  // GRO-04: the code was right, so the check below runs at once and takes them in, as it does for the link.
  const [codeDone, setCodeDone] = useState(false);
  // Counts down 60s after each successful resend so the button doesn't
  // re-enable until Supabase's server-side rate limit has also rolled
  // over. Displayed inline as "Resend in 47s…".
  const [resendCooldown, setResendCooldown] = useState(0);

  // Live email-arrived check — once the user taps the verification link
  // in their inbox, supabase.auth.getSession() starts returning a
  // confirmed session. Polling every 5s lets us auto-advance the moment
  // that flips, so the user doesn't have to come back and tap a button.
  useEffect(() => {
    let cancelled = false;
    let lastRefreshAt = 0;
    let refreshFailureReported = false;
    const advanceIfVerified = async () => {
      const { data, error } = await supabase.auth.getSession();
      if (cancelled || error) return;
      const sessionUser = data.session?.user;
      if (sessionUser?.email && !sessionUser.email_confirmed_at) {
        // The signed-in session is authoritative: a stale sessionStorage
        // address from an earlier signup in this tab must not win, or Resend
        // would mail the wrong address (lh-authz-rls review, Q193).
        const sessionEmail = sessionUser.email;
        setPrefillEmail((cur) => (cur === sessionEmail ? cur : sessionEmail));
      }
      if (sessionUser?.email_confirmed_at) {
        // Owner 11-20: the sign-up is verified, so /signup no longer says "Check your email to finish" (safeStorage never throws).
        clearPendingSignup();
        spendLinkSecret("auth");
        try {
          sessionStorage.removeItem(PENDING_EMAIL_KEY);
        } catch {
          // Silent by design: a failed clear leaves the pending address in
          // sessionStorage, which dies with the tab anyway. The navigation
          // below is what actually matters and happens regardless.
        }
        // Into the app. `postAuthDestination` spends a stored job intent /
        // `?redirect=` target (the job a logged-out visitor tapped before
        // signing up) and otherwise returns /home; ProtectedRoute there
        // sends an incomplete profile on to /complete-profile. This hop used
        // to live on /account-pending, which the email link opened (Q193).
        // 11-07: GoTrue's own link (switch off) lands here with the sign-up's redirect_to query, so the job or the
        // Declutter item it carried is read here too.
        if (sendBackToApp()) { setBackToApp(true); return; }
        navigate(holdLinkSecrets(postAuthDestination(confirmedFallback(), confirmLinkJob(location.search), confirmLinkItem(location.search))), { replace: true });
        return;
      }
      // Signed in but unconfirmed: `email_confirmed_at` is baked into the
      // session JWT, so a link clicked on ANOTHER device (or in another
      // browser) would leave this tab waiting forever. Re-issue the token from
      // the auth row at most every REFRESH_INTERVAL_MS; the next poll then
      // reads the confirmed session. A failed refresh is not shown (the next
      // one retries) but is reported once per visit.
      if (sessionUser && Date.now() - lastRefreshAt >= REFRESH_INTERVAL_MS) {
        lastRefreshAt = Date.now();
        const noteFailure = (err: unknown) => {
          if (refreshFailureReported) return;
          refreshFailureReported = true;
          report(err, { severity: "warning", tags: { source: "SignupPending.refreshSession" } });
        };
        try {
          const { error: refreshErr } = await supabase.auth.refreshSession();
          if (refreshErr) noteFailure(refreshErr);
        } catch (err) {
          // Not silent: noteFailure calls report() (once per visit); the next
          // poll retries the refresh.
          noteFailure(err);
        }
      }
    };
    void advanceIfVerified();
    const interval = window.setInterval(advanceIfVerified, VERIFY_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [navigate, codeDone]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  // One tap. The address is the one we're already telling the user about,
  // so asking them to re-type it into a form was ceremony around a value we
  // already had. Nothing to open, nothing to close.
  const handleResend = () => sendLinkTo(prefillEmail);
  const sendLinkTo = async (address: string) => {
    if (resendCooldown > 0 || resending || !address.trim()) return;
    setResending(true);
    // Same landing as Signup's first email (`emailRedirectTo` there): the link
    // opens THIS page, whose poll admits the confirmed account into the app.
    // Without it the resent link fell back to the project's Site URL.
    // Never held on the security box unless the server refuses (A3-B1).
    const { error } = await runWithCaptcha(turnstileRef.current, (captchaToken) => supabase.auth.resend({
      type: "signup",
      email: address.trim(),
      options: {
        emailRedirectTo: getSignupConfirmRedirect(peekJobIntent() ?? peekSignupRedirectJob() ?? confirmLinkJob(location.search),
          peekSignupRedirectItem() ?? confirmLinkItem(location.search), peekSignupResume() ?? confirmLinkResume(location.search)),
        captchaToken,
      },
    }));
    setResending(false);
    if (error) {
      // Walk 12-1 #22: the request never reached the server (offline, dropped). Nothing was sent, and a lost
      // connection says nothing about the address, so say so and keep the button: no "on its way", no cooldown.
      if (isAuthNetworkFailure(error)) {
        toast.error(authConnectionTrouble());
        return;
      }
      // Nothing was sent, and a refused security check says nothing about the
      // address, so it is named rather than shown as "sent".
      if (isCaptchaError(error.message)) {
        toast.error(recognizedAuthError(error.message) ?? wl("fd.pend.captchaFailed", "The security check didn’t finish. Try again."));
        return;
      }
      const msg = (error.message ?? "").toLowerCase();
      // F260c (audit 11-10): a 429 whose words were "For security purposes, you can only request this after 46
      // seconds" matched none of these and fell through to "Resent". The status says it, whatever the words.
      const limited = (error as { status?: number }).status === 429 || msg.includes("only request this after");
      if (limited || msg.includes("rate") || msg.includes("limit") || msg.includes("too many")) {
        toast.error(wl("forgot.tooMany", AUTH_RATE_LIMIT_MESSAGE));
        return;
      }
      // Fall through: this screen must not reveal whether an address has an
      // account, so every other failure reads as success (see ForgotPassword).
    }
    // Member report 2026-10-23 (iPhone Safari, signed out): "I press resend
    // but nothing happens". Her address was ALREADY confirmed, and Supabase
    // answers a signup resend for a confirmed address with success and sends
    // nothing; the only sign of it was this button's label turning "Resent".
    // Now every success shows the result panel below, which also offers the
    // way out for an already-confirmed address (Log in). It cannot say which
    // case this is: signed out, that would tell anyone whether an address has
    // a confirmed account. (Signed in AND confirmed never stays here: the poll
    // above takes that session into the app.)
    setPrefillEmail(address);
    setResent(true);
    setSends((n) => n + 1);
    setResendCooldown(RESEND_COOLDOWN_S);
  };

  // Owner 11-20 (ease batch): /signup's "Check your email to finish" card (PendingSignupCard) comes here with
  // `resend` set, so its "Send a new link" sends one (once per arrival; the security check runs as for a tap).
  const resendAsked = (location.state as { resend?: boolean } | null)?.resend === true;
  const resendOnArrival = useRef(false);
  useEffect(() => {
    if (!resendAsked || resendOnArrival.current || !prefillEmail) return;
    resendOnArrival.current = true;
    void handleResend();
    // handleResend reads the latest state when it runs; this fires once per arrival.
  }, [resendAsked, prefillEmail]);

  // Numbered rather than icon-only: the three cards are a SEQUENCE (verify →
  // sign-in → start), and three unrelated glyphs (envelope, arrow, sparkles)
  // didn't read as an order at a glance. The numeral replaces the icon in the
  // same token square used elsewhere for a step marker (see AwardGateDialog's
  // RequirementRow), rather than introducing a new badge style.
  const stepIcon = (step: number) => (
    <div
      className="w-9 h-9 rounded-ds-md flex items-center justify-center flex-shrink-0 mt-0.5"
      style={{ background: "hsl(var(--bark) / 0.1)" }}
    >
      {/* --sage-ink, not --bark. Byte-identical in light mode (both 70 20%
          33%, both measure 5.31:1 here), so the light badge does not move; the
          dark value is the lifted one. The tint behind the numeral is
          --bark/0.1, and that 10% wash is enough to take the DARK numeral from
          4.95:1 on the bare card to 4.21:1 inside the badge — under the 4.5:1
          this 15px text needs. --sage-ink gives 6.49:1 there. The badge's own
          tint darkening its own label is the kind of thing only a measurement
          of the composited pixels catches. */}
      <span className="text-ds-15 font-bold" style={{ color: "hsl(var(--sage-ink))" }} aria-hidden="true">
        {step}
      </span>
    </div>
  );

  // Scanner-safe confirm link (lead, 2026-10-25; _shared/confirmLink.ts): an
  // email link that carries a token_hash opens this page and spends the token
  // only on the person's tap, so a mail scanner's pre-fetch cannot use it up.
  // An expired or already-used link lands here too, with a way to get a new one.
  // SEQ-01: the token was taken out of the address before the page ran (src/lib/linkSecrets.ts). Someone who has just
  // signed up here (router state) waits for a new email, whatever older link this tab was opened with.
  const confirmLink = readConfirmLink((routerEmail ? null : heldLink) ?? location.search, location.hash);
  // FTU-0015 (audit 12-3): the link may open in a different browser than the sign-up; say it worked here, and where to go.
  // FTU-0002: the AASA now opens the ?token_hash= link in the app, where "Started in the app? Open it" makes no sense.
  // HSU-05: toast.success is silenced (toastPolicy.ts), so nobody ever read this. Home shows nothing that says it.
  const sayConfirmedHere = () => confirmConsequential(isInNativeApp() ? wl("fd.pend.confirmedInApp", "Email confirmed. You’re logged in.")
    : wl("fd.pend.confirmedHere", "Email confirmed. You’re logged in here. Started in the Louisiana Helpr app or another window? Open it and tap Log in."), { id: "email-confirmed", duration: 10_000 });
  if (backToApp) {
    return (
      <AuthShell hideHeader hideBack centerColumn maxWidth="sm" noWebChrome>
        <div className="liquid-glass auth-card p-card space-y-section" data-testid="signup-pending-back-to-app">
          <AuthCardHead testId="signup-pending-back-head" title={wl("fd.pend.appTitle", "You’re confirmed")} />
          <p className="text-ds-14 font-sans text-center text-balance" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wl("fd.pend.appBody", "Go back to the Louisiana Helpr app to finish.")}
          </p>
          <Button asChild variant="primary" size="authMain" className="w-full rounded-full">
            <a href="helpr:///home">{wl("fd.pend.appOpen", "Open the app")}</a>
          </Button>
        </div>
      </AuthShell>
    );
  }
  if (confirmLink.kind !== "none") {
    // FTU-1572: an app sign-up confirmed in a browser says go back to the app instead. Typed optional, so the spread
    // below reads as "may replace onConfirmed" (it does only when sendBackToApp()).
    const backToAppProps: { onConfirmed?: () => void } = sendBackToApp() ? { onConfirmed: () => { clearPendingSignup(); setBackToApp(true); } } : {};
    return (
      <AuthShell hideHeader hideBack centerColumn maxWidth="sm" noWebChrome>
        <div className="liquid-glass auth-card p-card space-y-section">
          {/* FTU-0014: the heading lives in ConfirmLinkPanel so it follows the panel's state (One more tap / expired). */}
          <ConfirmLinkPanel
            key={confirmLink.kind === "token" ? confirmLink.tokenHash : "expired"}
            token={confirmLink.kind === "token" ? { tokenHash: confirmLink.tokenHash, type: confirmLink.type } : null}
            email={prefillEmail}
            setEmail={setPrefillEmail}
            onConfirmed={() => { clearPendingSignup(); sayConfirmedHere(); navigate(holdLinkSecrets(postAuthDestination(confirmedFallback(), confirmLinkJob(location.search), confirmLinkItem(location.search))), { replace: true }); }}
            // FTU-1572: an app sign-up confirmed in a browser says go back to the app instead (this later prop wins).
            {...backToAppProps}
            onResend={handleResend}
            resending={resending}
            resendCooldown={resendCooldown}
          />
        </div>
      {/* Walk 12-1 #24/#100: English / Español under the card, as on Log in, Sign up, Forgot and Reset. */}
      <div className="flex justify-center pt-3" data-pending-language="">
        <LanguageToggle />
      </div>
      </AuthShell>
    );
  }

  return (
    /* Spec v2 rebuild (audit 2026-10-21): /login's centered card (maxWidth
       sm, H mark + one sentence-case heading inside the card), not a Title
       Case [back] [title] row over a full-width box. No back arrow: the
       account already EXISTS here, so "back" to the signup form invites a
       duplicate attempt; the card's own "Start over" and "Log in" links are
       the ways out. noWebChrome like every auth sibling (a "Get Started"
       button above "your account exists" contradicted the card). */
    <AuthShell hideHeader hideBack centerColumn maxWidth="sm" noWebChrome>
      <div className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-6">
        <AuthCardHead testId="signup-pending-card-head" title={bounced ? wl("fd.pend.bouncedTitle", "Our email didn’t reach you") : wl("fd.pend.title", "Check your email")} />
        {/* Name the ADDRESS. It's the one fact this screen exists to
            convey — how someone catches "jane@gmial.com" without opening
            the resend panel to look. Falls back to the generic sentence on
            a cold load, where router state carries no email. */}
        {bounced ? <BouncedNote email={prefillEmail} onChangeIt={forgetPendingAddress} /> : <>
        {note && <PendingNote kind={note} email={prefillEmail} />}
        <p className="text-ds-14 font-sans text-center text-balance" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wl("fd.pend.sentLead", "We’ve sent a verification link to")}{" "}
          {prefillEmail
            ? <span className="font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{prefillEmail}</span>
            : wl("fd.pend.yourEmail", "your email")}
          {/* Audit 11-30 Low #63: "Tap the link in it", the words step 2 uses (was "Click it"). */}
          {wl("fd.pend.sentTail", ". Tap the link in it to confirm your account.")}
        </p>
        {/* V-071 (audit 12-3): the wrong-address way out sits right under the address, not at the bottom. Re-entering
            the address is the only practical fix once the auth row exists against a typo. */}
        <p className="-mt-4 text-ds-13 font-sans text-center" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wl("fd.pend.wrongAddress", "Wrong address?")}{" "}
          {/* FTU-0012: forget the mistyped address first, or /signup opens its "Check your email" card for it. */}
          <Link to="/signup" onClick={forgetPendingAddress} data-pending-start-over="" className="tap-44 font-semibold hover:underline" style={{ color: "hsl(var(--bark))" }}>
            {wl("fd.pend.changeIt", "Change it")}
          </Link>
        </p>

        <div className="border-t pt-6 grid gap-4 text-left" style={{ borderColor: "hsl(var(--olivewood) / 0.12)" }}>
          <div className="flex items-start gap-3">
            {stepIcon(1)}
            <div>
              <p className="text-ds-13 font-sans font-semibold" style={{ color: "hsl(var(--ink-deep))" }} data-pending-step="1">{wl("fd.pend.step1From", "Open the email from Louisiana Helpr.")}</p>
              {/* V-072 / FTU-0010 / FTU-1694 (audit 12-3): who it's from, its subject, and where it hides. */}
              <p className="text-ds-13 font-sans mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-pending-find-email="">
                {wl("fd.pend.step1Find", "It’s from noreply@louisianahelpr.com, subject “Confirm your email for Louisiana Helpr”. Not there? Check Spam or Promotions.")}
              </p>
              <OpenMailButton email={prefillEmail} />
            </div>
          </div>

          <div className="flex items-start gap-3">
            {stepIcon(2)}
            <div className="min-w-0 flex-1">
              <p className="text-ds-13 font-sans font-semibold" style={{ color: "hsl(var(--ink-deep))" }} data-pending-step="2">{wl("fd.pend.step2", "Tap the link. It signs you in wherever it opens.")}</p>
              <p className="text-ds-13 font-sans mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {/* V-074 (audit 12-3): the way in sits right here, not in a small link at the bottom. */}
                {wl("fd.pend.step2OtherLead", "Opened it in another browser or app?")}{" "}
                <Link to="/login" state={prefillEmail ? { email: prefillEmail.trim() } : undefined} className="tap-44 font-semibold underline" style={{ color: "hsl(var(--bark))" }} data-pending-step2-login="">
                  {wl("fd.pend.step2OtherLink", "Log in here")}
                </Link>
              </p>
              {keptHere && (
                <p className="text-ds-13 font-sans mt-1 font-semibold" style={{ color: "hsl(var(--ink-deep))" }} data-testid="pending-kept-here">
                  {tv(keptHere === "sell" ? "verify.keptListingHere" : "verify.keptPostHere")}
                </p>
              )}
              {/* GRO-04: or finish right here. A new email brings a new code, so a resend starts the box over. */}
              {prefillEmail && <PendingCodeBox key={`${prefillEmail}:${sends}`} email={prefillEmail} onConfirmed={() => setCodeDone(true)} />}
            </div>
          </div>

          <div className="flex items-start gap-3">
            {stepIcon(3)}
            <div>
              {/* This step has now been wrong in BOTH directions, so the
                  history is worth keeping.

                  It first said "Start right away / You’re all set — post and
                  accept jobs the moment you're in", which was written when
                  signup collected only email + password: the confirmation poll
                  above navigates to `/complete-profile`, and back then a
                  five-field form was waiting there. So it was changed to
                  "Finish your profile — a short form: name, photo, date of
                  birth, phone and city".

                  Signup then MOVED those five fields into its own step 2
                  (`SignupStep2`, owner decision 2026-08-29), which is completed
                  BEFORE this screen is ever reached. `PROFILE_GATE_FIELDS`
                  (ProtectedRoute.tsx) is those fields minus the photo, which
                  left the gate on 2026-10-09; so an email
                  signup satisfies `isProfileComplete` on arrival and
                  CompleteProfile's own guard (`CompleteProfile.tsx:535`)
                  bounces straight to /home. The user never sees a form —
                  step 3 was describing work they had already finished, on the
                  one screen whose entire job is to set expectations about what
                  happens next.

                  What is still true is the deferred identity check: signup
                  collects no ID; the check comes once per account when the member
                  posts a job, gets hired, or lists, buys or claims on Declutter, or takes
                  a first payout (owner decisions 10-30). Naming it here is the difference
                  between "you're all set" and a promise we break later. */}
              {/* F030 (owner UI audit 11-09): the steps are short, and step 3 no longer says "you'll land straight in
                  the app", which confused someone signing up on the website. */}
              <p className="text-ds-13 font-sans font-semibold" style={{ color: "hsl(var(--ink-deep))" }} data-pending-step="3">{wl("fd.pend.step3Then", "Then you’re in: post, apply, buy or sell.")}</p>
              {/* FTU-0166 (audit 12-3): someone who signed up from a job hears they'll land back on it. */}
              {pendingJob && (
                <p className="text-ds-13 font-sans mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-pending-back-to-job="">
                  {wl("fd.pend.backToJob", "Then we’ll take you back to the job you picked.")}
                </p>
              )}
              {/* Audit 11-20 night #20/#25 (owner 11-20): no ID talk on a sign-up screen. The check comes later
                  (a poster's first offer, a Helpr's first hire, a delivery) and is explained there. */}
            </div>
          </div>
        </div>
        </>}

        {/* The escape hatches (resend, start over, log in), stacked and
            centred: the card is /login's 384px column now, too narrow to
            pair three sentences on one row. */}
        <div className="border-t pt-4 space-y-2 text-center" style={{ borderColor: "hsl(var(--olivewood) / 0.12)" }}>
          {prefillEmail && !bounced && (
            <p className="text-ds-13 font-sans shrink-0" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {wl("fd.pend.didntGet", "Didn’t get it?")}{" "}
              <InlineTextButton
                onClick={handleResend}
                disabled={resending || resendCooldown > 0}
                /* The shared in-sentence link (Q2709): text-sized so this paragraph keeps the 19px line of the links
                   beside it, with the shared 44px touch overlay. WCAG 2.5.8 exempts controls inline in a sentence. */
                className="font-semibold disabled:no-underline"
                style={{ color: resendCooldown > 0 ? "hsl(var(--olivewood) / 0.8)" : "hsl(var(--bark))" }}
              >
                {/* F259e (audit 11-10): "Resent (58s)" read as a broken label; it now says when you can send again. */}
                {resending ? wl("fd.pend.sending", "Sending…") : resendCooldown > 0 ? wl("fd.pend.resendIn", `Resend in ${resendCooldown}s`, { s: resendCooldown }) : wl("fd.pend.resend", "Resend")}
              </InlineTextButton>
            </p>
          )}
          {!prefillEmail && <AskForAddress onSend={(a) => void sendLinkTo(a)} sending={resending} />}
          {resent && !bounced && (
            <div
              role="status"
              data-resend-result=""
              className="rounded-ds-md px-3 py-3 text-left space-y-2"
              style={{ background: "hsl(var(--bark) / 0.06)" }}
            >
              <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--ink-deep))" }}>
                {wl("fd.pend.resentLead", "If")} <span className="font-semibold [overflow-wrap:anywhere]">{prefillEmail}</span> {wl("fd.pend.resentTail", "still needs confirming, a new link is on its way. Check your spam folder too.")}
              </p>
              <p className="text-ds-13 font-sans" style={{ color: "hsl(var(--ink-deep))" }}>
                {wl("fd.pend.alreadyConfirmed", "Already confirmed your email? Log in to continue.")}
              </p>
              <Button asChild variant="primary" size="sm" className="w-full">
                <Link to="/login">{wl("fd.pend.logIn", "Log in")}</Link>
              </Button>
            </div>
          )}
          {/* FTU-0011 (audit 12-3): confirmed already? A real button, right after Resend. */}
          {!resent && !bounced && (
            <div className="flex items-center justify-center gap-2 text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              <span>{wl("fd.pend.confirmedQ", "Confirmed?")}</span>
              <Button asChild variant="outline" size="sm" data-pending-login-button="">
                <Link to="/login" state={prefillEmail ? { email: prefillEmail.trim() } : undefined}>{wl("fd.pend.logIn", "Log in")}</Link>
              </Button>
            </div>
          )}
          {/* F260a (audit 11-10): a person whose email never comes had no way on but waiting. */}
          <p className="text-ds-13 font-sans shrink-0" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-pending-support="">
            {wl("fd.pend.stillNothingShort", "Still nothing?")}{" "}
            <Link to={`/support?topic=login&subject=${encodeURIComponent(wl("fd.pend.supportSubject", "My confirmation email didn’t arrive"))}`} className="font-semibold hover:underline" style={{ color: "hsl(var(--bark))" }}>
              {wl("fd.pend.contactSupport", "Contact support")}
            </Link>
          </p>
        </div>
        {/* FTU-0011 (audit 12-3): last, below the ways to fix a stuck email. Owner 11-20 (ease batch, item 6): nothing waits on the email but the final step. Browse, or start a post;
            posting live, messaging and paying say "Check your email to finish" (PendingSignupCard on /signup). */}
        <nav aria-label={tv("verify.whileWait")} className="border-t pt-4 space-y-2" style={{ borderColor: "hsl(var(--olivewood) / 0.12)" }} data-testid="pending-while-you-wait">
          <p className="text-ds-13 font-sans font-semibold text-center" style={{ color: "hsl(var(--ink-deep))" }}>{tv("verify.whileWait")}</p>
          {/* V-073 (audit 12-3): small buttons in one row, so they don't outweigh the real step (open your email). */}
          <div className="flex flex-wrap justify-center gap-2" data-pending-while-row="">
            {pendingItem && <Button asChild variant="primary" size="sm" data-pending-back-to-item=""><Link to={`/declutter/item/${pendingItem}`}>{tv("verify.backToItem")}</Link></Button>}
            <Button asChild variant="outline" size="sm"><Link to="/browse">{tv("verify.browseJobs")}</Link></Button>
            {/* FTU-1694: a guest whose post is kept here is not offered a fresh one. FTUD-5: nor one who came to buy. */}
            {!keptHere && !pendingItem && <Button asChild variant="outline" size="sm"><Link to="/post-job" onClick={(e) => { if (ageUnder) { e.preventDefault(); explainAge("post"); } }} {...ageGatedProps("post")}>{tv("verify.startPost")}</Link></Button>}
            <Button asChild variant="outline" size="sm"><Link to="/declutter">{tv("verify.browseDeclutter")}</Link></Button>
          </div>
        </nav>
        <TurnstileField ref={turnstileRef} action="signup_resend" className="mt-3" />
      </div>
      {/* Walk 12-1 #24/#100: English / Español under the card, as on Log in, Sign up, Forgot and Reset. */}
      <div className="flex justify-center pt-3" data-pending-language="">
        <LanguageToggle />
      </div>
    </AuthShell>
  );
};

export default SignupPending;
