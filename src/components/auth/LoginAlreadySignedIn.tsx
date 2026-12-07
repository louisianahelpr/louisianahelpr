import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import AuthShell from "@/components/auth/AuthShell";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { supabase } from "@/integrations/supabase/client"; // Login already imports it, so /login's first paint does not grow
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { hasPersistedSession, useAuthReady } from "@/hooks/useAuthReady";
import { signOutWithPushCleanup } from "@/lib/authSignOut";
import { report } from "@/lib/errorLogger";
import { useSignOutAction } from "@/hooks/useSignOutAction";
import { postAuthDestination } from "@/lib/jobIntent";
import { clearPendingSignup } from "@/lib/pendingSignup";
import { splitName } from "@/lib/splitName";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here
import { wordInLang } from "@/lib/i18n/inLang";
import { skeletonOnDemand } from "@/lib/skeletonOnDemand";

/**
 * Login's loading frame, the same on-demand chunk App.tsx's /login route fallback loads (so it is usually here already).
 * Imported statically (Login's chunk importing it too), ui/skeleton came out as a chunk of its own on /home's critical
 * path (CI 47687940071, Q178, land #5160).
 */
const LoginRouteSkeleton = skeletonOnDemand(() => import("@/components/LoginRouteSkeleton"));

/**
 * V-065 review: two-step sign-in is held only on this page (handleLogin), so a session that reached the password but
 * not the 6-digit code (AAL1 with a factor waiting) is NOT "already logged in". Before the card shows, the session's
 * level is read; while that runs Login's loading frame shows. Code still owed: Login reopens its code step for that
 * factor (onNeedsCode). Any error, or a level that wants a code with no factor to ask for: fail closed like
 * handleLogin, sign out and show the form.
 */
type ArrivalOptions = { onNeedsCode?: (factorId: string) => void };

async function twoStepState(): Promise<{ ok: true } | { ok: false; factorId: string | null }> {
  try {
    const { data: aal, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !aal) return { ok: false, factorId: null };
    if (aal.nextLevel !== "aal2" || aal.currentLevel === "aal2") return { ok: true };
    const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
    if (factorsError) return { ok: false, factorId: null };
    return { ok: false, factorId: factors?.totp.find((f) => f.status === "verified")?.id ?? null };
  } catch (err) {
    report(err, { severity: "error", tags: { area: "auth", op: "loginTwoStepState" } });
    return { ok: false, factorId: null };
  }
}

/**
 * V-065 (visual audit 12-3, High): a signed-in member who opened /login got the blank form and "Welcome back,
 * neighbor.", with nothing saying they were already in, so they typed their password again or made a second account.
 *
 * Whether someone was signed in is read ONCE, when auth is first ready. A sign-in made on this page (password, the
 * two-step code, Apple or Google) happens after that and keeps its own way into the app; Log out here forgets it.
 * While a stored session is still being read, Login's own loading frame shows, never the form.
 */
export function useSignedInOnArrival({ onNeedsCode }: ArrivalOptions = {}) {
  const { user, isReady } = useAuthReady();
  const [arrival, setArrival] = useState<boolean | null>(() => (isReady ? !!user : null));
  const [tokenOnArrival] = useState(hasPersistedSession);
  const [twoStepDone, setTwoStepDone] = useState(false);
  const needsCode = useRef(onNeedsCode);
  needsCode.current = onNeedsCode;
  if (arrival === null && isReady) setArrival(!!user);
  const signedIn = arrival === true && !!user;
  useEffect(() => {
    if (!signedIn || twoStepDone) return;
    let live = true;
    void twoStepState().then(async (state) => {
      if (!live) return;
      if (state.ok) { setTwoStepDone(true); return; }
      setArrival(false);
      if (state.factorId && needsCode.current) needsCode.current(state.factorId);
      else await signOutWithPushCleanup();
    });
    return () => { live = false; };
  }, [signedIn, twoStepDone]);
  const checking = (!isReady && tokenOnArrival) || (signedIn && !twoStepDone);
  return { checking, user: signedIn && twoStepDone ? user : null, forget: () => setArrival(false) };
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
  // A pressed Log out: the one sign-out hook (disabled and "Logging out…" while it runs; src/hooks/useSignOutAction.ts).
  const { signingOut, signOut } = useSignOutAction();
  if (checking || !user) return <LoginRouteSkeleton />;
  const goOn = () => {
    clearPendingSignup(); // signed in, so no sign-up on this device is waiting on its email
    navigate(postAuthDestination("/home"), { replace: true });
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
