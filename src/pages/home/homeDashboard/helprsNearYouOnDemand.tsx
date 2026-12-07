import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadModule, untilReload } from "@/lib/loadModule";
import { helprsNearMeQuery } from "./helprsNearMe";

const Row = lazy(() => loadModule(() => import("./HelprsNearYou")).then((m) => (m ? { default: m.HelprsNearYou } : untilReload())));

/**
 * Home's "Helprs near you" row (Q2008), its code fetched only once a neighbour has opted in (Q178 critical-path
 * budget, land #5157; the same shape as payoutFailedOnDemand.tsx). The read is the row's own (helprsNearMeQuery, same
 * key), started on Home's first render as before; the row draws nothing until someone in the member's parish turns on
 * "Show me in Helprs near you" (off by default), so most members' Home never needs its chunk.
 */
export function HelprsNearYou({ userId }: { userId: string | undefined }) {
  const { data } = useQuery(helprsNearMeQuery(userId));
  if (!data || data.length === 0) return null;
  return <Suspense fallback={null}><Row userId={userId} /></Suspense>;
}
