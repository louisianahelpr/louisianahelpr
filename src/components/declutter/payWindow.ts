import { useEffect, useRef, useState } from "react";
import type { CartLine } from "@/lib/declutter/api";

/**
 * DEC-122 (deep audit 12-03): until when Pay works for one seller's checkout: the soonest line's pay_until
 * (declutter_my_cart, 20261203181503), or its checkout_by before that deploy. No new payment page starts after a line's
 * hold + 10 min unless its order already has a page, so the cart's time and Pay follow this, not the hold alone.
 */
export function payUntilOf(lines: readonly Pick<CartLine, "checkout_by" | "pay_until">[]): string {
  let best = "";
  let bestAt = Infinity;
  for (const l of lines) {
    const iso = l.pay_until ?? l.checkout_by;
    const at = Date.parse(iso);
    if (at < bestAt) {
      best = iso;
      bestAt = at;
    }
  }
  return best;
}

/**
 * DEC-122 (Q1-05 review 3): the lines of one seller's checkout that Pay still covers at `now`. A line past its pay_until
 * is left out by declutter_start_checkout, so it leaves the checkout (its price off the total) while another line is
 * still payable; only when every line is past its time does the checkout keep them all, so Pay says the time ran out.
 */
export function linesStillPayable<T extends Pick<CartLine, "checkout_by" | "pay_until">>(lines: readonly T[], now: number): T[] {
  const open = lines.filter((l) => Date.parse(l.pay_until ?? l.checkout_by) > now);
  return open.length > 0 ? open : [...lines];
}

/** Longest wait setTimeout takes (about 24.8 days); a later deadline is checked again then. */
const MAX_WAIT_MS = 2_147_483_647;

/** True once `iso` has passed, and turns true at that moment while the screen stays open. False with no time. */
export function usePayOver(iso: string | null | undefined): boolean {
  const at = iso ? Date.parse(iso) : NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!Number.isFinite(at) || at <= now) return undefined;
    const id = setTimeout(() => setNow(Date.now()), Math.min(at - now + 50, MAX_WAIT_MS));
    return () => clearTimeout(id);
  }, [at, now]);
  return Number.isFinite(at) && at <= now;
}

/**
 * DEC-122 (Q1-05 review 3): re-renders the caller, and calls `onTick`, the moment the soonest still-future time in
 * `times` passes. The cart uses it so a line whose hold or pay time ends with the screen open leaves its checkout then,
 * and the cart is read again, instead of waiting for a refocus or a remount.
 */
export function useTickAt(times: readonly (string | null | undefined)[], onTick?: () => void): void {
  const [tick, setTick] = useState(0);
  const onTickRef = useRef(onTick);
  useEffect(() => {
    onTickRef.current = onTick;
  });
  const now = Date.now();
  let next = Infinity;
  for (const iso of times) {
    const at = iso ? Date.parse(iso) : NaN;
    if (Number.isFinite(at) && at > now && at < next) next = at;
  }
  useEffect(() => {
    if (!Number.isFinite(next)) return undefined;
    const id = setTimeout(() => {
      setTick((n) => n + 1);
      onTickRef.current?.();
    }, Math.min(next - Date.now() + 25, MAX_WAIT_MS));
    return () => clearTimeout(id);
  }, [next, tick]);
}
