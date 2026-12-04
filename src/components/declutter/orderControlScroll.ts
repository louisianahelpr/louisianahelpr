/**
 * Where a Buying order card's Details opens to (DeclutterHandoverViews OrderCard). Split out to keep that file under
 * its size ratchet.
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** Area 05 #20: the card actions whose control is the time picker (buyerNextAction's English names). */
export const BOOKING_ACTIONS = new Set(["Book a pickup time", "Pick a pickup time", "Book a time to meet"]);

/**
 * Opening Details scrolls to the next action's control. Area 05 #20 (design audit 11-18): "Book a pickup time" did
 * nothing visible: the Book button stays disabled until a time is picked (so the old selector skipped it) and the
 * seller's times load after the body opens. A booking action now waits (up to 3 s) for the picker itself
 * ([data-booking-picker], BookingPanel) and scrolls to it. Returns the cleanup.
 */
export function goToOrderControl(body: HTMLElement | null, booking: boolean, target = "[data-booking-picker]"): (() => void) | undefined {
  if (!body) return undefined;
  const scroll = (el: HTMLElement) => { el.scrollIntoView?.({ block: "center" }); el.focus({ preventScroll: true }); };
  if (!booking) {
    const go = body.querySelector<HTMLElement>(".btn-grad-primary:not([disabled]), input, select");
    if (go) scroll(go);
    return undefined;
  }
  const tryPicker = () => {
    const picker = body.querySelector<HTMLElement>(target);
    if (!picker) return false;
    scroll(picker);
    return true;
  };
  if (tryPicker() || typeof MutationObserver === "undefined") return undefined;
  const watch = new MutationObserver(() => { if (tryPicker()) stop(); });
  const timer = setTimeout(() => stop(), 3000);
  const stop = () => { watch.disconnect(); clearTimeout(timer); };
  watch.observe(body, { childList: true, subtree: true });
  return stop;
}

/**
 * OrderCard's Details body ref and its two scrolls: opening Details goes to the next action's control, and DEC-248's
 * "Something wrong?" on the head opens Details at Ask for a refund (the panel loads lazily, so it waits for
 * [data-refund-request]). Returns the body ref and the refund trigger.
 */
export function useOrderControlScroll(open: boolean, view: { action: string | null } | undefined) {
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !view) return;
    return goToOrderControl(bodyRef.current, BOOKING_ACTIONS.has(view.action ?? ""));
  }, [open, view]);
  const [toRefund, setToRefund] = useState(0);
  useEffect(() => {
    if (!open || !toRefund) return;
    return goToOrderControl(bodyRef.current, true, "[data-refund-request]");
  }, [open, toRefund]);
  const goToRefund = useCallback(() => setToRefund((n) => n + 1), []);
  return { bodyRef, goToRefund };
}
