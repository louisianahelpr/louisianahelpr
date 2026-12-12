/**
 * OWN-6: where the Jobs list holds its deliveries (JobsDeliveries.tsx). The feed mounts this with the job list, so the
 * deliveries' code and read both start after the jobs are on screen. Signed out it is empty, like the Deliver tab, which
 * lists deliveries to members only; under a filter no delivery can answer, nothing is read.
 */
import { Suspense, lazy } from "react";
import { loadModule } from "@/lib/loadModule";
import { deliveriesFitFilters } from "@/lib/helprTasks/jobsBoard";
import type { JobsDeliveriesProps } from "./JobsDeliveries";

const Nothing = () => null;
// A chunk that will not load leaves the jobs exactly as they were.
const JobsDeliveries = lazy(() =>
  loadModule(() => import("./JobsDeliveries")).then((m) => m ?? { default: Nothing }, () => ({ default: Nothing })),
);

export function JobsDeliveriesSlot({ userId, savedOnly, ...rest }: Omit<JobsDeliveriesProps, "userId"> & { userId: string | undefined; savedOnly: boolean }) {
  if (!userId || !deliveriesFitFilters(rest.filters, savedOnly)) return null;
  return (
    <Suspense fallback={null}>
      <JobsDeliveries userId={userId} {...rest} />
    </Suspense>
  );
}
