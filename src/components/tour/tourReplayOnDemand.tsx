import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { loadModule, untilReload } from "@/lib/loadModule";

const Host = lazy(() => loadModule(() => import("./TourReplayHost")).then((m) => (m ? { default: m.TourReplayHost } : untilReload())));

/**
 * Home's "Take the tour again" host (TourReplayHost), its code fetched only once /home?tour=1 arrives (Q178
 * critical-path budget; the same shape as helprsNearYouOnDemand.tsx). It stays mounted from then on, so the host can
 * drop the param and keep the coach marks open.
 */
export function TourReplayHost(props: { userId?: string; onActiveChange?: (active: boolean) => void }) {
  const [params] = useSearchParams();
  const asked = params.get("tour") === "1";
  const [seen, setSeen] = useState(asked);
  if (asked && !seen) setSeen(true);
  if (!seen && !asked) return null;
  return <Suspense fallback={null}><Host {...props} /></Suspense>;
}
