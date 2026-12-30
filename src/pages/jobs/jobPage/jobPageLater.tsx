/**
 * SPQ-03: the job page's parts that only some jobs have (an instant booking, a crew, a repeating job's dates, the payout
 * setup line). Each draws only once the job's own answer says so, so its code comes then, and the job, its next step and
 * its buttons do not wait for it. Same names and props as the parts themselves. Guard: src/test/coldPagesStayLight.test.ts.
 */
import { lazy, Suspense, type ComponentProps } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";

const LaterInstantBookPanel = lazy(() => loadModule(() => import("@/components/jobs/InstantBookPanel"))
  .then((m) => (m ? { default: m.InstantBookPanel } : untilReload())));
const LaterInstantBookingCard = lazy(() => loadModule(() => import("@/components/jobs/InstantBookingCard"))
  .then((m) => (m ? { default: m.InstantBookingCard } : untilReload())));
const LaterGroupJobHelpers = lazy(() => loadModule(() => import("@/components/GroupJobHelpers"))
  .then((m) => (m ? { default: m.GroupJobHelpers } : untilReload())));
const LaterSeriesDates = lazy(() => loadModule(() => import("@/components/series/JobSeriesCardControls"))
  .then((m) => (m ? { default: m.SeriesDatesForJob } : untilReload())));
const LaterPayoutSetup = lazy(() => loadModule(() => import("@/components/payouts/PayoutSetupJobNotice"))
  .then((m) => (m ? { default: m.PayoutSetupJobNotice } : untilReload())));

export function InstantBookPanel(props: ComponentProps<typeof LaterInstantBookPanel>) {
  return <Suspense fallback={null}><LaterInstantBookPanel {...props} /></Suspense>;
}
export function InstantBookingCard(props: ComponentProps<typeof LaterInstantBookingCard>) {
  return <Suspense fallback={null}><LaterInstantBookingCard {...props} /></Suspense>;
}
export function GroupJobHelpers(props: ComponentProps<typeof LaterGroupJobHelpers>) {
  return <Suspense fallback={null}><LaterGroupJobHelpers {...props} /></Suspense>;
}
export function SeriesDatesForJob(props: ComponentProps<typeof LaterSeriesDates>) {
  return <Suspense fallback={null}><LaterSeriesDates {...props} /></Suspense>;
}
export function PayoutSetupJobNotice(props: ComponentProps<typeof LaterPayoutSetup>) {
  return <Suspense fallback={null}><LaterPayoutSetup {...props} /></Suspense>;
}
