/**
 * CompleteProfile's wait card: signed in, but the profile row is not there yet (a brand-new account, or a slow first
 * read), with a way out (moved out of CompleteProfile.tsx, Q806).
 * FTU-0111 (audit 12-3): it speaks to a brand-new account ("Setting up your account"), uses the 16px auth-card heading,
 * and after SLOW_MS says it is slow and offers Try again and support, so nobody sits on a spinner with only Log out.
 */
import { useEffect, useState } from "react";
import { AuthCardMarkRow, AuthCardTitle } from "@/components/auth/AuthCardHead";
import { Button } from "@/components/ui/button";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import type { useLanguage } from "@/lib/i18n/language";

type T = ReturnType<typeof useLanguage>["t"];

export const CHECKING_PROFILE_SLOW_MS = 20_000;

export function CheckingProfileCard({ signingOut, onSignOut, onRetry, t }: { signingOut: boolean; onSignOut: () => void; onRetry: () => void; t: T }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), CHECKING_PROFILE_SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    // FTU-0124: the auth card the two profile steps use (H mark row, frameless below 480px).
    <div className="w-full max-w-sm liquid-glass auth-card p-5 sm:p-6 lg:p-8 text-center">
      <AuthCardMarkRow noBack />
      <div className="flex justify-center mb-4">
        <HelprSpinner size={24} />
      </div>
      <AuthCardTitle>{t("profileGate.settingUp")}</AuthCardTitle>
      <p className="mt-2 text-ds-13 text-muted-foreground">
        {t("profileGate.settingUpBody")}
      </p>
      {slow && (
        <div className="mt-4 space-y-3" data-checking-profile-slow="">
          <p className="text-ds-13 text-foreground" role="status">{t("profileGate.slow")}</p>
          <Button type="button" variant="primary" size="lg" onClick={onRetry} className="w-full">
            {t("profileGate.tryAgain")}
          </Button>
          <p className="text-ds-13 text-muted-foreground">
            {t("profileGate.stuck")}{" "}
            <a href="/support" className="font-semibold hover:underline" style={{ color: "hsl(var(--bark))" }}>
              {t("profileGate.contactSupport")}
            </a>
          </p>
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        size="lg"
        onClick={onSignOut}
        disabled={signingOut}
        className="mt-5 w-full"
      >
        {signingOut ? t("profileGate.loggingOut") : t("profileGate.signOut")}
      </Button>
    </div>
  );
}
