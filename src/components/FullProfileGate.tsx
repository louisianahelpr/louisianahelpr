import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { isProfileComplete, isProfileGateAllowed } from "@/components/ProtectedRoute";

/**
 * FTU-0886: ProtectedRoute's `fullProfile` step on its own, for a page that must first decide whether it is open at
 * all. The shop pages put it INSIDE ShopsGate, so a closed Shops shows Coming soon right away instead of sending the
 * member through the whole profile form first. The route's own ProtectedRoute has already handled signed out,
 * unconfirmed email and consent; this adds only the name step, with the same rule and the same ?next= carry.
 */
export function FullProfileGate({ children }: { children: ReactNode }) {
  const { user, profile } = useCurrentUser();
  const location = useLocation();
  if (
    user?.email_confirmed_at &&
    profile &&
    profile.is_legacy_user !== true &&
    !isProfileComplete(profile, user) &&
    !isProfileGateAllowed(location.pathname, location.search)
  ) {
    const intended = location.pathname + location.search;
    return <Navigate to={`/complete-profile?next=${encodeURIComponent(intended)}`} replace />;
  }
  return <>{children}</>;
}
