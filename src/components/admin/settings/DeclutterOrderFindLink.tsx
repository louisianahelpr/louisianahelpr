/**
 * FTUD-214 (12-11): order ids on Admin > Declutter were a copy-paste chore, and the Problems card's order link reloaded
 * the whole page (a typed note was lost). Every short id is this link now: it keeps the real href (open in a new tab
 * still works), but a plain click puts the order into "Find an order" on this page and scrolls there, with no reload.
 * DeclutterOrderLookupCard listens for FIND_ORDER_EVENT.
 */
import type { MouseEvent } from "react";
import { orderCode } from "@/lib/declutter/adminProblemWords";

export const FIND_ORDER_EVENT = "lh:declutter-find-order";

export function findOrderHref(orderId: string): string {
  return `/admin?view=declutter&find=${encodeURIComponent(orderId)}`;
}

/** Puts the order into Find an order without a reload. True when the card was there to take it. */
export function findOrderInPage(orderId: string): boolean {
  if (typeof window === "undefined") return false;
  const card = document.getElementById("dcl-find");
  if (!card) return false;
  window.history.replaceState(window.history.state, "", findOrderHref(orderId));
  window.dispatchEvent(new CustomEvent(FIND_ORDER_EVENT, { detail: orderId }));
  card.scrollIntoView?.({ behavior: "smooth", block: "start" });
  return true;
}

export function OrderFindLink({ orderId, label }: { orderId: string; label?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (findOrderInPage(orderId)) e.preventDefault();
  };
  return (
    <a href={findOrderHref(orderId)} onClick={onClick} className="link-standard" data-order-find-link={orderId}>
      {label ?? `Order ${orderCode(orderId)}`}
    </a>
  );
}
