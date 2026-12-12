import { DeclutterGate } from "@/components/declutter/declutterUi";
import { DeclutterHomeSkeleton } from "@/components/declutter/DeclutterSkeletons";
import DeclutterHome from "@/components/declutter/DeclutterHomeEntry";
import { lazy, Suspense, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useFeatureStatus } from "@/hooks/useFeature";
import { releaseDeclutterShell } from "@/components/declutter/declutterShell";
import { t } from "@/lib/i18n/language";
import { afterCardPath, afterCardReturnState, takeAfterCard } from "@/lib/declutter/afterCard";

// B77 (2026-11-01, "Nothing slow for users"): what only some visits draw loads on its own. The agreed-sales view
// (Declutter switched off) is the whole checkout (~24 KB gz), and each chat opens only from its link's parameter.
const FinishSales = lazy(() => import("@/components/declutter/DeclutterTradeViews").then((m) => ({ default: m.FinishSalesView })));
const HandoverTalk = lazy(() => import("@/components/declutter/DeclutterHandoverTalk").then((m) => ({ default: m.HandoverTalkFromLink })));
const OrderTalk = lazy(() => import("@/components/declutter/DeclutterOrderTalk").then((m) => ({ default: m.OrderTalkFromLink })));
const DeliveryTalk = lazy(() => import("@/components/declutter/DeliveryTalk").then((m) => ({ default: m.DeliveryTalkFromLink })));

function FinishSalesView() {
  return <Suspense fallback={<DeclutterHomeSkeleton />}><FinishSales /></Suspense>;
}

/** Q2462: ?talk=<id>. The chat's code loads only when a link carries one. */
function HandoverTalkFromLink() {
  const [params] = useSearchParams();
  if (!params.get("talk")) return null;
  return <Suspense fallback={null}><HandoverTalk /></Suspense>;
}

/** D2-1: ?order_talk=<order id>. The chat's code loads only when a link carries one. */
function OrderTalkFromLink() {
  const [params] = useSearchParams();
  if (!params.get("order_talk")) return null;
  return <Suspense fallback={null}><OrderTalk /></Suspense>;
}

/** FTUD-150: ?delivery_talk=<task id>, from a delivery chat alert. The chat's code loads only when a link carries one. */
function DeliveryTalkFromLink() {
  const [params] = useSearchParams();
  if (!params.get("delivery_talk")) return null;
  return <Suspense fallback={null}><DeliveryTalk /></Suspense>;
}

/**
 * /declutter: the 404 unless the hidden 'declutter' switch is on (DeclutterGate),
 * except that a member with a sale already agreed gets the cart and their sales
 * to finish it (row 62).
 */
export default function DeclutterPage() {
  // Asked HERE, alongside the gate's 'declutter' read, so DeclutterHome's tab
  // row (which waits for this answer, Q?declutter-settle) finds it already in
  // instead of asking only once the gate opens. Same query key, one request.
  useFeatureStatus("declutter_wanted");
  // Q2705 B: index.html drew Declutter's loading frame first (#lh-declutter-shell); take it away once this is painted,
  // or, when it carries the first card photos, once Browse's cards are painted (declutterShell.ts; capped).
  useEffect(() => releaseDeclutterShell(), []);
  // Back from Stripe's card page (declutter-card returns to
  // /declutter?card=saved or ?card=cancelled): a member who left an item to buy
  // or offer goes back to it; with a saved card it carries on with that action
  // (src/lib/declutter/afterCard.ts), cancelled just lands on the item again.
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const cardReturn = params.get("card");
  useEffect(() => {
    if (cardReturn !== "saved" && cardReturn !== "cancelled") return;
    const next = takeAfterCard();
    if (!next) {
      // FTU-0716: nothing remembered (private mode, another tab, over 30 minutes): say whether the card saved, and drop
      // ?card so the address no longer carries it.
      const words = t(cardReturn === "saved" ? "decl.cardReturn.saved" : "decl.cardReturn.cancelled");
      toast(words); // the build's "sonner" is the queueing facade (sonnerFacade.ts): the toaster loads after first paint
      setParams((p) => { const n = new URLSearchParams(p); n.delete("card"); return n; }, { replace: true });
      return;
    }
    navigate(afterCardPath(next.itemId, next), { replace: true, state: afterCardReturnState(cardReturn === "saved", next) });
  }, [cardReturn, navigate, setParams]);
  return (
    <>
      <DeclutterGate skeleton={<DeclutterHomeSkeleton />} agreedSales={<Suspense fallback={<DeclutterHomeSkeleton />}><FinishSalesView /></Suspense>}>
        <DeclutterHome />
      </DeclutterGate>
      {/* Q2462: the handover chat opens over the page from ?talk=<id> (its notices and the checkout link there).
          FTU-1156: outside the gate too, like the order chat below, so the link works with Declutter switched off. */}
      <HandoverTalkFromLink />
      {/* D2-1: the paid-order chat opens over the page from ?order_talk=<order id> (the button on each paid order, its
          notices). OUTSIDE the gate: a paid sale carries on with Declutter switched off (row 62), and the gate drew
          its children only while the switch was on, so a notice's link opened nothing. The server decides who may
          read it (the order's buyer or seller only). */}
      <OrderTalkFromLink />
      {/* FTUD-150: the delivery chat opens over the page from ?delivery_talk=<task id> (its alert's link). */}
      <DeliveryTalkFromLink />
    </>
  );
}
