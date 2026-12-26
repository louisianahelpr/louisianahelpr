import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/button";
import { report } from "@/lib/errorLogger";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useProfileWaitPhase } from "@/hooks/useFeedPhase";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { rememberAdminDevice } from "@/lib/adminDevice";

// FTU-1140 (fix queue 12-03): a confirmed non-admin gets the same 404 page the `*` route shows, in place, instead of a
// silent bounce to /home. Lazy, so the admin chunk does not carry the 404 page for the admins who never see it.
const NotFound = lazy(() => import("@/pages/info/NotFound"));

interface AdminRouteProps {
  children: React.ReactNode;
}

/**
 * Admin gate. Three outcomes, because the role lookup has three answers —
 * see `AdminStatus` in useCurrentUser.
 *
 * This component used to read only `isAdmin`, and `isAdmin === false` meant
 * BOTH "we asked and you are not an admin" and "we could not ask". So a real
 * admin on a slow connection — anything that pushed the `user_roles` read past
 * the hook's 10s timeout — was silently redirected to /home, with nothing
 * on screen to say a lookup had failed and no way to retry short of a reload
 * that would race the same timeout again. Reproduced against prod on
 * 2026-08-31 with the role row present and the response body confirmed
 * `[{"role":"admin"}]`. Two lanes lost the admin surfaces to exactly this.
 *
 * The privilege check is NOT weakened by the fix. `unknown` grants nothing —
 * it renders a retry card, which is a *denial* with an explanation, not an
 * admission. Only a CONFIRMED `admin` renders `children`; a confirmed
 * `not_admin` gets the app's 404 page (FTU-1140: it used to be bounced to /home
 * with no word), because for them a "we couldn't verify" card would be a lie in
 * the other direction.
 */
const AdminRoute = ({ children }: AdminRouteProps) => {
  const { adminStatus, isLoading, refresh, profileQuery } = useCurrentUser();
  // Q571: offline before the role lookup ever answered, the lookup is paused
  // and `isLoading` stays true: the spinner below span for as long as the
  // connection was down. Say so instead. Grants nothing (children still need
  // a confirmed "admin").
  const phase = useProfileWaitPhase(profileQuery);
  const [retrying, setRetrying] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // AR-012 (lh-authz-rls 2026-09-04): this used to call report() directly in
  // the render body. React can render a component multiple times for one
  // commit (StrictMode double-invoke, a state update during render from a
  // sibling, etc.), and errorLogger batches same-tick calls into one INSERT
  // (src/lib/errorLogger.ts) — so `error_logs` showed 2 rows per incident
  // with identical microsecond timestamps, inflating any alert threshold on
  // this signal. Effect + dependency array reports exactly once per actual
  // transition into "unknown". `location.search` is included so the `?view=`
  // being opened is recoverable from the log — previously only `pathname`
  // was recorded, which is why a locked-out admin's exact destination
  // couldn't be reconstructed after the fact.
  //
  // While the lookup is in flight adminStatus is ALSO "unknown" (no data yet),
  // so without the isLoading guard this reported on every admin page load:
  // 121 prod rows 2026-09-04..13, none with the retry card on screen.
  useEffect(() => {
    if (isLoading || adminStatus !== "unknown") return;
    report(new Error("AdminRoute: admin role indeterminate (access denied, retryable)"), {
      severity: "warning",
      tags: { source: "AdminRoute.adminStatusUnknown" },
      context: { path: location.pathname, search: location.search },
    });
  }, [adminStatus, isLoading, location.pathname, location.search]);

  // FTU-1141: this device's next /admin starts the console beside the gate only when an admin was here.
  useEffect(() => {
    if (!isLoading && adminStatus !== "unknown") rememberAdminDevice(adminStatus === "admin");
  }, [adminStatus, isLoading]);

  if (isLoading && phase === "offline-empty") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-premium-page px-5">
        <OfflineEmptyState
          body="The admin panel will load here as soon as you're back online."
          onRetry={() => { void refresh(); }}
        />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-premium-page">
        <HelprSpinner size={36} />
      </div>
    );
  }

  // Could not determine the role. Deny access — but say so, and offer the
  // retry, instead of bouncing an admin to /home as if we had checked.
  if (adminStatus === "unknown") {
    // Reporting moved to the effect above (AR-012) — this branch only renders.
    return (
      <div className="min-h-screen flex bg-premium-page">
        <ErrorState
          title={w("adm.gate.loadFail", "We couldn’t open this page.")}
          body={w("adm.gate.body", "Check your connection and try again.")}
          retryDisabled={retrying}
          retryLabel={retrying ? w("adm.gate.retrying", "Trying again…") : w("adm.gate.retry", "Try again")}
          onRetry={() => {
            setRetrying(true);
            void refresh().finally(() => setRetrying(false));
          }}
          secondaryAction={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/home")}
              className="text-ds-13"
            >
              {w("adm.gate.home", "Go to Home")}
            </Button>
          }
        />
      </div>
    );
  }

  // Confirmed non-admin: the 404 page, the same one any unknown address shows (FTU-1140). Grants nothing.
  if (adminStatus !== "admin") {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-premium-page">
            <HelprSpinner size={36} />
          </div>
        }
      >
        <NotFound />
      </Suspense>
    );
  }

  return <>{children}</>;
};

export default AdminRoute;
