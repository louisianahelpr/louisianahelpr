// The Selling tab's gate for the approval card (moved unchanged out of DeclutterHomeView.tsx, 2026-12-03, to keep that
// view under the 600-line component threshold).
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchListedForMe, LISTED_FOR_ME_KEY } from "@/lib/declutter/listForSeller";

// Q178 (12-03 train): the approval card's code (its pickup times, the Select, the sell-form and list-for-seller words)
// loads only when a Helpr-written listing waits for this seller. Static, it put ~23 KB gz on every Selling and Buying
// first load. Same query key as the card, so the card reads the rows this already fetched.
const ListedForYouCardBody = lazy(() => import("./ListedForYouCard").then((m) => ({ default: m.ListedForYouCard })));
export function ListedForYouCard({ userId }: { userId: string }) {
  const { data: rows = [] } = useQuery({ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe });
  if (rows.length === 0) return null;
  return <Suspense fallback={null}><ListedForYouCardBody userId={userId} /></Suspense>;
}
