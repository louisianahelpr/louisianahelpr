import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { SECURITY_AUTH_USER_KEY, readSecurityAuthUser } from "./securityAuthUser";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getPublicResetPasswordUrl } from "@/lib/authRedirects";
import { confirmConsequential } from "@/lib/toastPolicy";
import { captchaRefusal } from "@/lib/turnstile";
import { useCaptcha } from "@/hooks/useCaptcha";
import { TurnstileField } from "@/components/auth/TurnstileField";
import { AhaEvent, track } from "@/lib/analytics";
import "@/lib/i18n/enAccount";
import { useLanguage } from "@/lib/i18n/language";

/**
 * Profile > Security's Password card: mails a reset link to the account's
 * address. Split out of SecurityTab when the reset call gained its Turnstile
 * token (Q1314).
 */
/**
 * FTU-0607 / FTU-1422 (fix queue 12-3 Q4-09): a member who only ever signed in with Google or Apple was told to
 * "Reset" a password they never had. The identities (the tab's one auth read, Q1648) only show whether an "email"
 * identity exists, and setting a password through the recovery link may not add one, so "no email identity" can't
 * prove "no password". For that member the card says what is true either way: "No password yet? We'll email a link
 * to set or reset one." with "Email me a link". Unknown (loading, failed, no identities) keeps the Reset wording.
 */
function noEmailIdentity(user: User | undefined): boolean {
  const ids = user?.identities ?? [];
  return ids.length > 0 && !ids.some((i) => i.provider === "email");
}

export function PasswordResetCard({ email }: { email: string | null | undefined }) {
  const [resettingPassword, setResettingPassword] = useState(false);
  const captcha = useCaptcha();
  const { t } = useLanguage();
  const { data: socialOnly = false } = useQuery<User, Error, boolean>({
    queryKey: SECURITY_AUTH_USER_KEY,
    queryFn: readSecurityAuthUser,
    select: noEmailIdentity,
    staleTime: 30_000,
    // The whole auth User (phone, metadata, factors) never goes to IndexedDB.
    meta: { persist: false },
  });
  return (
    <div data-social-only={socialOnly ? "" : undefined} className="rounded-2xl liquid-glass p-3.5">
      {/* UI-16 (audit 12-25): the button shares the TITLE's line and the prose has the card's whole width under it, as the
          Email card above (audit 11-27 #70). Beside the button the prose was a strip two words wide on a phone. */}
      <div className="flex items-start gap-2">
        <div className="w-8 h-8 my-1.5 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          <Lock className="w-4 h-4 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-11 items-center justify-between gap-2" data-security-title-line="">
            <h2 className="min-w-0 font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
              {t("sec.password")}
            </h2>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              // Reset needs an address to mail the link to. It used to be
              // enabled-but-inert without one (the handler early-returned in
              // silence), which reads as a broken button.
              disabled={!email || resettingPassword}
              // The name starts with the words on the button, so voice control finds it (WCAG 2.5.3; nightly #4733), and
              // steps aside while the button says "Sending…".
              aria-label={resettingPassword ? undefined : socialOnly ? t("sec.emailLinkAria") : t("sec.pwAria")}
              onClick={async () => {
                if (!email || resettingPassword) return;
                setResettingPassword(true);
                const { error } = await captcha.run((captchaToken) =>
                  supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: getPublicResetPasswordUrl(), captchaToken }),
                );
                setResettingPassword(false);
                if (error) toast.error(captchaRefusal(error.message) ?? t("sec.pwFailed"));
                // Say it worked — the only visible change was the button label
                // flicking back from "Sending…", which reads as nothing happened.
                else {
                  // Same event as ForgotPassword (Q2852): the freshness check counts every app-asked recovery email.
                  track(AhaEvent.PasswordResetSent);
                  confirmConsequential(t("sec.pwSent", { email }));
                }
              }}
            >
              {resettingPassword ? t("acct.sending") : socialOnly ? t("sec.emailLink") : t("sec.changePassword")}
            </Button>
          </div>
          <p className="text-ds-13 font-sans mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {socialOnly ? t("sec.pwBodySocial") : t("sec.pwBody")}
          </p>
        </div>
      </div>
      <TurnstileField ref={captcha.ref} action="password_reset" className="mt-2" />
    </div>
  );
}
