import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthReady } from "@/hooks/useAuthReady";
import { twoStepRedirect } from "@/lib/twoStep";

/**
 * SEC-05 (audit 12-25): around EVERY route (App.tsx), so no page can be forgotten. A session that gave the password but
 * still owes its 6-digit code goes to Log in, which opens on the code step and comes back here after
 * (LoginAlreadySignedIn's onNeedsCode). Guests, and members without two-step, pass straight through.
 */
export function TwoStepGate({ children }: { children: ReactNode }) {
  const { owesTwoStep } = useAuthReady();
  const { pathname, search } = useLocation();
  const to = owesTwoStep ? twoStepRedirect(pathname, search) : null;
  return to ? <Navigate to={to} replace /> : <>{children}</>;
}
