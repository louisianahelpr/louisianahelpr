import { lazy, Suspense } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";
import { usePosterFirstJob } from "./posterFirstJob";

const Card = lazy(() => loadModule(() => import("./PosterFirstJobCard")).then((m) => (m ? { default: m.PosterFirstJobCard } : untilReload())));

/**
 * Home's poster first-week checklist (UX-5), its code fetched only when there is a checklist to draw (Q178 critical-path
 * budget; the same shape as helprsNearYouOnDemand.tsx). The read is the card's own (usePosterFirstJob, same key, and
 * Home's entry prefetch), started on Home's first render as before; the card draws nothing until a posted job is
 * waiting on its first finish, so most members' Home never needs its chunk.
 */
export function PosterFirstJobCard({ userId }: { userId: string | undefined }) {
  const { data } = usePosterFirstJob(userId);
  if (!data || !data.posted || data.finished) return null;
  return <Suspense fallback={null}><Card userId={userId} /></Suspense>;
}
