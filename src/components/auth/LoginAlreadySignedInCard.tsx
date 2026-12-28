import { useNavigate } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import AuthShell from "@/components/auth/AuthShell";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useSignOutAction } from "@/hooks/useSignOutAction";
import { postAuthDestination } from "@/lib/jobIntent";
import { holdLinkSecrets } from "@/lib/linkSecrets";
import { clearPendingSignup } from "@/lib/pendingSignup";
import { splitName } from "@/lib/splitName";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * V-065: the "You're already logged in" card on /login (LoginAlreadySignedIn.tsx decides when it shows). Its own chunk
 * (Q178, land #5197): only a visitor who is already signed in ever draws it, so a guest's /login no longer downloads it,
 * its sign-out hook or the name helper.
 */
/** "Emma H.", else the email: the name the account signed up with. */
function shortName(user: User): string {
  const full = (user.user_metadata as { full_name?: unknown } | null)?.full_name;
  const { firstName, lastName } = splitName(typeof full === "string" ? full : "");
  return firstName ? `${firstName}${lastName ? ` ${lastName[0]}.` : ""}` : user.email ?? "";
}

export default function LoginAlreadySignedInCard({ user, forget }: { user: User; forget: () => void }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  // A pressed Log out: the one sign-out hook (disabled and "Logging out…" while it runs; src/hooks/useSignOutAction.ts).
  const { signingOut, signOut } = useSignOutAction();
  const goOn = () => {
    clearPendingSignup(); // signed in, so no sign-up on this device is waiting on its email
    navigate(holdLinkSecrets(postAuthDestination("/home")), { replace: true });
  };
  const logOut = () => {
    forget();
    void signOut({});
  };
  return (
    <AuthShell hideHeader hideBack centerColumn maxWidth="sm" noWebChrome>
      {/* Log in's card scale from sm up; the phone padding is the shared card token (cardPaddingToken). */}
      <div className="liquid-glass auth-card p-card sm:p-6 lg:p-8 space-y-6 text-center" data-testid="login-already-signed-in">
        <AuthCardHead title={t("login.alreadyTitle")} sub={t("login.alreadyAs", { name: shortName(user) })} />
        <Button type="button" variant="primary" className="w-full" onClick={goOn}>{t("login.alreadyGoHome")}</Button>
        <p className="text-ds-13">
          <InlineTextButton onClick={logOut} disabled={signingOut} className="font-semibold" style={{ color: "hsl(var(--bark))" }}>
            {signingOut ? wordInLang("acct.loggingOut", "Logging out…") : t("login.alreadyNotYou")}
          </InlineTextButton>
        </p>
      </div>
    </AuthShell>
  );
}
