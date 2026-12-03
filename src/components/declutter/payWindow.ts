import { useEffect, useState } from "react";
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
