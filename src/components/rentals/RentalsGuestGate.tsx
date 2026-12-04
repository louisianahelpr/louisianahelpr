import type { ReactNode } from "react";
import ProtectedRoute from "@/components/ProtectedRoute";
import { useAuthReady } from "@/hooks/useAuthReady";
import { HomesOpensSoon } from "@/components/rentals/rentalsUi";

/**
 * FTU-0903: a signed-out visitor on an old or shared /rentals link sees the public "Coming soon" screen, not a
 * log-in wall that only leads to "Coming soon". Members (and the wait before auth answers) go through
 * ProtectedRoute as before. Same pattern as DeclutterGuestOrMember.
 */
export default function RentalsGuestGate({ children }: { children: ReactNode }) {
  const { user, isReady } = useAuthReady();
  if (!isReady || user) return <ProtectedRoute>{children}</ProtectedRoute>;
  return <HomesOpensSoon />;
}
