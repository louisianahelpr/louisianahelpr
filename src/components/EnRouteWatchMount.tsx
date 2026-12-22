import { Suspense } from "react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePageReadsSettled } from "@/hooks/usePageReadsSettled";
import { optionalLazy } from "@/lib/optionalLazy";

// The location code loads only for a signed-in member, after the page's own reads (the NeedsYouMount pattern).
const EnRouteWatcher = optionalLazy(() => import("./tracker/EnRouteWatcher"), "EnRouteWatcher");

/**
 * JOB-259: mounted once at the app's root (App.tsx), so a Helpr who is on the way keeps sharing their location with
 * the poster on every page, not only while the job's card is open.
 */
export default function EnRouteWatchMount() {
  const { user } = useCurrentUser();
  const settled = usePageReadsSettled();
  if (!user || !settled) return null;
  return (
    <Suspense fallback={null}>
      <EnRouteWatcher key={user.id} userId={user.id} />
    </Suspense>
  );
}
