import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client"; // Login already imports it, so /login's first paint does not grow
import { hasPersistedSession, useAuthReady } from "@/hooks/useAuthReady";
import { signOutWithPushCleanup } from "@/lib/authSignOut";
import { report } from "@/lib/errorLogger";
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

/**
 * The card itself, in its own chunk (Q178, land #5197): /login's critical path is every guest's, and only a visitor who
 * is already signed in draws it. Until it is in hand, Login's loading frame shows, as it does while `checking`.
 */
const AlreadySignedInCard = lazy(() => import("@/components/auth/LoginAlreadySignedInCard"));

export function LoginAlreadySignedIn({ checking, user, forget }: ReturnType<typeof useSignedInOnArrival>) {
  if (checking || !user) return <LoginRouteSkeleton />;
  return (
    <Suspense fallback={<LoginRouteSkeleton />}>
      <AlreadySignedInCard user={user} forget={forget} />
    </Suspense>
  );
}
