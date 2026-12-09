import { MailCheck } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { AuthCardMarkRow } from "@/components/auth/AuthCardHead";
import { AuthModeTabs } from "@/components/auth/AuthModeTabs";
import { safeInternalRedirect } from "@/lib/authRedirects";
import { loginUrlFor } from "@/lib/jobIntent";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { OpenMailButton } from "@/pages/auth/signupPending/OpenMailButton";
import "@/lib/i18n/enVerify";

/**
 * Owner 2026-11-20 (ease batch, item 6): the final step for someone whose sign-up email is not verified yet. Every
 * action that needs an account (posting live, messaging, paying) sends a signed-out visitor to /signup; with a sign-up
 * waiting on this device (src/lib/pendingSignup.ts) /signup shows this instead of a second form: a friendly "Check your
 * email to finish", a resend (on /signup-pending, which holds the captcha-checked resend and the session poll), and a
 * way to use another address. What they started stays where it was (the job post draft, the redirect back to it).
 *
 * FTU-0003 / FTU-1679: most people confirm in another browser, so this browser keeps the card, and on a phone the
 * navbar's only way in ("Join / Log in") opens /signup. The card now carries Sign up's own head (the H with the back
 * arrow, and the Log in | Create account tabs) and leads with "Already confirmed? Log in", the typed address carried.
 */
export function PendingSignupCard({ email, onUseDifferent }: { email: string; onUseDifferent: () => void }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  // The tabs' Log in side keeps a pending, same-site ?redirect= (SignupStep1's rule, FTU-0145).
  const pendingRedirect = safeInternalRedirect(useSearchParams()[0].get("redirect"));
  const loginHref = pendingRedirect ? loginUrlFor(pendingRedirect) : "/login";
  return (
    <section aria-labelledby="pending-signup-title" className="space-y-4 text-center" data-testid="pending-signup-card">
      <div className="flex flex-col items-center text-center gap-1.5" data-testid="pending-signup-card-head">
        <AuthCardMarkRow />
        <div className="w-full mt-3"><AuthModeTabs active="signup" loginHref={loginHref} email={email} /></div>
      </div>
      <span aria-hidden className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <MailCheck className="h-6 w-6 text-primary" />
      </span>
      <h2 id="pending-signup-title" className="font-moment text-ds-22 leading-tight text-foreground">{t("verify.checkTitle")}</h2>
      <p className="text-ds-14 text-muted-foreground text-balance [overflow-wrap:anywhere]">{t("verify.checkBody", { email })}</p>
      {/* FTU-0010 (audit 12-3): the same sender, subject and Spam tip as Check your email, and its open-mail button. */}
      <p className="text-ds-13 text-muted-foreground text-balance" data-pending-find-email="">
        {wl("fd.pend.step1Find", "It’s from noreply@louisianahelpr.com, subject “Confirm your email for Louisiana Helpr”. Not there? Check Spam or Promotions.")}
      </p>
      <OpenMailButton email={email} />
      <Button asChild variant="primary" className="w-full">
        <Link to={loginHref} state={{ email }} data-pending-signup-login="">{t("verify.confirmedLogIn")}</Link>
      </Button>
      <Button type="button" variant="outline" className="w-full" onClick={() => navigate("/signup-pending", { state: { email, resend: true } })}>
        {t("verify.resend")}
      </Button>
      <p className="text-ds-13">
        <InlineTextButton onClick={onUseDifferent} className="font-semibold" style={{ color: "hsl(var(--bark))" }}>
          {t("verify.different")}
        </InlineTextButton>
      </p>
    </section>
  );
}
