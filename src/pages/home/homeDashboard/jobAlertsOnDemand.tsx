import { lazy, Suspense } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";

/** Notifications at the New job alerts row (FTU-0487), for the rest of the alert settings. */
export const JOB_ALERTS_PATH = "/profile?tab=notifications&show=job-alerts";

const Card = lazy(() => loadModule(() => import("./JobAlertsCard")).then((m) => (m ? { default: m.JobAlertsCard } : untilReload())));

/**
 * Home's "Get told about new jobs nearby" card (FTU-0101), its code fetched only while job alerts are off on both
 * channels (Q178 critical-path budget, land #5160). FirstJobHome draws it only then, after its own read has answered,
 * so almost every member's Home never needs its chunk (its write, toast and refresh came onto /home's first load with it).
 */
export function JobAlertsCard({ userId }: { userId: string | null }) {
  return <Suspense fallback={null}><Card userId={userId} /></Suspense>;
}
