import { isAppleAccount, type GateUser } from "@/components/ProtectedRoute";

/**
 * FTU-0109 / FTU-0134 (fix queue 1203 Q3-39): the consent step said "Two quick steps … Then a few details" to every
 * member headed to a commitment route, because isProfileComplete includes the consent this very step is asking for
 * (always false here). Almost nobody had a second step: Google gives a name, Apple is never asked for one, and /book
 * and /declutter/wanted/new carry no fullProfile gate, so after Continue they went straight on.
 *
 * A details form follows ONLY when the next route passes `fullProfile` to ProtectedRoute in App.tsx (the paths below;
 * src/test/fixQueue1203/q3-39.test.tsx reads App.tsx and fails if they drift) AND the name is still missing AND the
 * account is not Apple's. Kept off profileGateRoutes.ts on purpose: that module rides every page's first load.
 */
const FULL_PROFILE_ROUTE_RE =
  /^\/(?:post-job|messages|declutter\/(?:sell|move)|quotes\/send\/[^/]+|shops\/(?:mine|dashboard)|rentals\/listings\/(?:new|[^/]+\/edit))\/?$/;

/** True when App.tsx gates this path with `fullProfile` (the name is asked before the member goes on). */
export function isFullProfileRoute(pathname: string): boolean {
  return FULL_PROFILE_ROUTE_RE.test(pathname.split(/[?#]/)[0] ?? "");
}

/** The consent step promises a second step only when the gate will really show the details form next. */
export function consentMoreToCome(profile: { full_name?: string | null } | null, user: GateUser, next: string): boolean {
  return isFullProfileRoute(next) && !isAppleAccount(user) && !(profile?.full_name ?? "").trim();
}
