import { lazy, Suspense, type ComponentProps } from "react";
import { JobCardSkeleton } from "@/components/ui/skeletons/JobCardSkeleton";
import { loadModule, untilReload } from "@/lib/loadModule";

/** SPQ-03: LicensedJobState, loaded only for a job open to licensed Helprs; until then the page's own loading card. */
const Later = lazy(() => loadModule(() => import("@/components/jobs/LicensedJobState"))
  .then((m) => (m ? { default: m.LicensedJobState } : untilReload())));

export function LicensedJobState(props: ComponentProps<typeof Later>) {
  return <Suspense fallback={<JobCardSkeleton />}><Later {...props} /></Suspense>;
}
