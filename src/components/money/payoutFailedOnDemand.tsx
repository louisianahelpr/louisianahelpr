import { lazy, Suspense } from "react";
import { useOpenPayoutFailures } from "@/components/money/payoutProblems";
import { loadModule, untilReload } from "@/lib/loadModule";

const Card = lazy(() => loadModule(() => import("./PayoutFailedCard")).then((m) => (m ? { default: m.PayoutFailedCard } : untilReload())));

/**
 * Home's "Your payout didn't go through" card (board 143), its code fetched only while a payout failure is open (Q178
 * critical-path budget, land #5149). The read is the card's own (useOpenPayoutFailures, same key), started on Home's
 * first render as before; the card draws nothing without a row, so almost every member's Home never needs its chunk.
 * When a failure is open the card follows its read by one small chunk.
 */
export function PayoutFailedCard() {
  const { data } = useOpenPayoutFailures();
  if (!data?.[0]) return null;
  return <Suspense fallback={null}><Card /></Suspense>;
}
