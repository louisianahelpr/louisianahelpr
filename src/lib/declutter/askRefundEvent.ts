/**
 * DEC-504 (fix queue 12-03, Q4-34): the review sheet's "Ask for a refund" closes the sheet and opens the order card's
 * own refund ask (DeclutterRefundBuyer), or brings the 24-hour check (BuyerCheckWindow) into view when the refund
 * switch is off. One window event per order id, so the sheet never reaches into the card's state.
 */
import { useEffect, useRef } from "react";

const ASK_REFUND_EVENT = "declutter:ask-refund";

export function askForRefund(orderId: string): void {
  window.dispatchEvent(new CustomEvent<string>(ASK_REFUND_EVENT, { detail: orderId }));
}

/** Runs `onAsk` when the review sheet asks this order's card to open its refund ask. */
export function useAskRefundListener(orderId: string, onAsk: () => void): void {
  const latest = useRef(onAsk);
  latest.current = onAsk;
  useEffect(() => {
    const handle = (e: Event) => {
      if ((e as CustomEvent<string>).detail === orderId) latest.current();
    };
    window.addEventListener(ASK_REFUND_EVENT, handle);
    return () => window.removeEventListener(ASK_REFUND_EVENT, handle);
  }, [orderId]);
}
