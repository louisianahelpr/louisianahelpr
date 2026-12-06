import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import AuthShell from "@/components/auth/AuthShell";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import LoginRouteSkeleton from "@/components/LoginRouteSkeleton";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { hasPersistedSession, useAuthReady } from "@/hooks/useAuthReady";
import { signOutWithPushCleanup } from "@/lib/authSignOut";
import { postAuthDestination } from "@/lib/jobIntent";
import { clearPendingSignup } from "@/lib/pendingSignup";
import { splitName } from "@/lib/splitName";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

/**
 * V-065 (visual audit 12-3, High): a signed-in member who opened /login got the blank form and "Welcome back,
 * neighbor.", with nothing saying they were already in, so they typed their password again or made a second account.
 *
 * Whether someone was signed in is read ONCE, when auth is first ready. A sign-in made on this page (password, the
 * two-step code, Apple or Google) happens after that and keeps its own way into the app; Log out here forgets it.
 * While a stored session is still being read, Login's own loading frame shows, never the form.
 */
export function useSignedInOnArrival() {
  const { user, isReady } = useAuthReady();
  const [arrival, setArrival] = useState<boolean | null>(() => (isReady ? !!user : null));
  const [tokenOnArrival] = useState(hasPersistedSession);
  if (arrival === null && isReady) setArrival(!!user);
  const checking = !isReady && tokenOnArrival;
  return { checking, user: arrival && user ? user : null, forget: () => setArrival(false) };
}

/** "Emma H.", else the email: the name the account signed up with. */
function shortName(user: User): string {
  const full = (user.user_metadata as { full_name?: unknown } | null)?.full_name;
  const { firstName, lastName } = splitName(typeof full === "string" ? full : "");
  return firstName ? `${firstName}${lastName ? ` ${lastName[0]}.` : ""}` : user.email ?? "";
}

export function LoginAlreadySignedIn({ checking, user, forget }: ReturnType<typeof useSignedInOnArrival>) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  if (checking || !user) return <LoginRouteSkeleton />;
  const goOn = () => {
    clearPendingSignup(); // signed in, so no sign-up on this device is waiting on its email
    navigate(postAuthDestination("/home"), { replace: true });
  };
  const logOut = async () => {
    setLeaving(true);
    forget();
    await signOutWithPushCleanup();
  };
  return (
    <AuthShell hideHeader hideBack centerColumn maxWidth="sm" noWebChrome>
      {/* Log in's card scale from sm up; the phone padding is the shared card token (cardPaddingToken). */}
      <div className="liquid-glass auth-card p-card sm:p-6 lg:p-8 space-y-6 text-center" data-testid="login-already-signed-in">
        <AuthCardHead title={t("login.alreadyTitle")} sub={t("login.alreadyAs", { name: shortName(user) })} />
        <Button type="button" variant="primary" className="w-full" onClick={goOn}>{t("login.alreadyGoHome")}</Button>
        <p className="text-ds-13">
          <InlineTextButton onClick={() => void logOut()} disabled={leaving} className="font-semibold" style={{ color: "hsl(var(--bark))" }}>
            {t("login.alreadyNotYou")}
          </InlineTextButton>
        </p>
      </div>
    </AuthShell>
  );
}
