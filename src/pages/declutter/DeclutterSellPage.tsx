import { lazy, Suspense } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { DeclutterGate } from "@/components/declutter/declutterUi";
import { DeclutterSellSkeleton } from "@/components/declutter/DeclutterSkeletons";
import SellFlow from "@/components/declutter/DeclutterSellView";
import SellChooser from "@/components/declutter/DeclutterSellChooser";
import { SellStrikesGate } from "@/components/declutter/SellStrikesGate";
import { useAuthReady } from "@/hooks/useAuthReady";
import { wantsBunch, wantsSellChooser } from "@/lib/declutter/sellChooser";
import { guestCanSell } from "@/lib/guestSellDraft";

// "Sell a bunch" (owner 2026-10-29) loads only when it is asked for.
const BunchFlow = lazy(() => import("@/components/declutter/DeclutterBunchView"));

/**
 * /declutter/sell: the 404 unless the hidden 'declutter' switch is on (DeclutterGate).
 * ?mode=bunch is "Sell a bunch": many items from many photos at once, same gate. ?mode=moving is the same flow with
 * the moving sale's date on top.
 * ?mode=choose is "What do you want to sell?" (owner 2026-10-30), now reached from "More ways to sell" on the one
 * screen: every Sell button opens one item straight away (SELL_START_PATH, ease batch 11-20); any other deep link
 * (?mode=bunch, ?mode=moving, ?item=, ?answer=, ?free=1, or none) opens its flow straight away.
 * FTUD-18 (12-11): no sell flow sits behind the one-time setup screen any more; each asks what it needs inline.
 * Owner 11-21 (src/lib/guestSellDraft.ts): a guest opens the one-item screen and fills it before signing up; every
 * other way to sell still asks them to log in first (guestCanSell).
 * DEC-309 (Q4-79): a seller at 3 or more strikes sees the paused notice instead of any sell flow (SellStrikesGate).
 */
export default function DeclutterSellPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const { user, isReady } = useAuthReady();
  if (isReady && !user && !guestCanSell(params)) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return (
    <DeclutterGate skeleton={<DeclutterSellSkeleton />}>
      <SellStrikesGate skeleton={<DeclutterSellSkeleton />}>
      {wantsSellChooser(params) ? (
        <SellChooser />
      ) : wantsBunch(params) ? (
        // FTUD-18 (12-11): no "Set up selling" screen first here either. Sell a bunch and the moving sale already ask the
        // address in their step 1 and the pickup times at "List them", so the gate only asked them twice.
        <Suspense fallback={<DeclutterSellSkeleton />}>
          <BunchFlow moving={params.get("mode") === "moving"} />
        </Suspense>
      ) : (
        // One item, Give it away, ?answer= and a saved draft (?item=): no setup screen first (ease batch, owner-approved
        // 11-20). A new listing asks a missing address inline and shows its starting pickup times (FirstSalePickup).
        <SellFlow />
      )}
      </SellStrikesGate>
    </DeclutterGate>
  );
}
