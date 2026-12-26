/**
 * JOBS-17: people asking for quotes sit in the normal Jobs list, not only behind the "Quotes wanted" filter. Mounted
 * where the deliveries group is (JobsDeliveriesSlot), so its code and read start after the jobs are on screen. Under a
 * filter or a search nothing is shown: a request has no price or map point to match one on.
 */
import { Suspense, lazy } from "react";
import { loadModule } from "@/lib/loadModule";

const Nothing = () => null;
// A chunk that will not load leaves the jobs exactly as they were.
const JobsQuoteRequests = lazy(() =>
  loadModule(() => import("./JobsQuoteRequests")).then((m) => m ?? { default: Nothing }, () => ({ default: Nothing })),
);

export function JobsQuoteRequestsSlot({ userId, narrowed }: { userId: string | undefined; narrowed: boolean }) {
  if (!userId || narrowed) return null;
  return (
    <Suspense fallback={null}>
      <JobsQuoteRequests />
    </Suspense>
  );
}
