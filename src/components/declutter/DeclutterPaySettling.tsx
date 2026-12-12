/**
 * B-1 (deep audit 2026-10-28, CRITICAL): after paying, the checkout returns to
 * /declutter?view=cart&paid=1, and the cart showed the UNPAID cart with a live
 * "Pay $34.30" for 10+ seconds (all 3 payments; the order was already paid in the
 * database). The cart read came from the saved cache (60 s fresh, kept on disk), and
 * the order only turns paid when Stripe's webhook lands, so a buyer could pay twice.
 *
 * On the return, then:
 *   - the page says "Payment received" at once (the checkout takes cards only, so
 *     Stripe sends the buyer to the success address only after the card was charged);
 *   - every Declutter read is asked again, never trusted from the cache, and the cart
 *     is read every 2 seconds until the checkout just paid has left it;
 *   - Pay for that checkout is off meanwhile. Which checkout it was is remembered at the
 *     Pay tap (this tab's session storage). If that is unknown, every Pay waits, for at
 *     most a minute.
 */
import { useEffect, useState } from "react";
import { trackStripeReturn } from "@/lib/declutter/stripeReturn";
import { useLocation, useSearchParams } from "react-router-dom";
import { t } from "@/lib/i18n/language";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchMyCart, type CartLine } from "@/lib/declutter/api";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enDeclBuy";

const KEY = "declutter:paying-seller";
const PAY_TAP_EVENT = "declutter:pay-tap";
/** How often the cart is read while the payment settles. */
const SETTLE_POLL_MS = 2_000;
/** After this, the notice says it is slow (with "Don't pay again" and Check again). */
const SETTLE_SLOW_MS = 60_000;
/**
 * FTUD-317: an unknown checkout used to free every Pay at the slow mark, right as "Don't pay again" showed. It now
 * holds Pay until the cart catches up, and only lets go after this long (so a cart that never settles, e.g. another
 * seller's unpaid checkout with storage blocked, cannot lock Pay for good).
 */
export const SETTLE_GIVE_UP_MS = 10 * 60_000;

/** Called on the Pay tap, just before the payment page opens. */
export function rememberPaying(sellerId: string) {
  // DEC-153: the "Not paid" line from a Back is gone the moment Pay is tapped again.
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PAY_TAP_EVENT));
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ sellerId, at: Date.now() }));
  } catch {
    // Storage blocked (a private window): the return then holds every Pay until the cart settles.
  }
}

function payingSeller(): string | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { sellerId?: unknown; at?: unknown } | null;
    // A payment page lives 31 minutes; an older note is about some other visit.
    if (v && typeof v.sellerId === "string" && typeof v.at === "number" && Date.now() - v.at < 2 * 3_600_000) return v.sellerId;
  } catch {
    // Unreadable or blocked storage: treated as "which checkout is unknown".
  }
  return null;
}

function forgetPaying() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Blocked storage: nothing was stored either.
  }
}

/** True once a read made AFTER the return shows no unpaid line left for the checkout just paid. */
function settledBy(lines: CartLine[] | undefined, updatedAt: number, returnedAt: number, sellerId: string | null): boolean {
  if (!lines || updatedAt < returnedAt) return false;
  const now = Date.now();
  return !lines.some((l) => l.my_side === "buyer" && l.status === "in_cart" && new Date(l.checkout_by).getTime() > now
    && (sellerId === null || l.seller_id === sellerId));
}

export type PaySettling = {
  /** Pay is held for this seller's checkout (or every checkout, when `sellerId` is null). */
  settling: boolean;
  sellerId: string | null;
  /** Past SETTLE_SLOW_MS without the cart catching up. */
  slow: boolean;
  /** DEC-153: the buyer is back from Stripe's page without paying (?back=1); shown once, until Pay is tapped again. */
  back: boolean;
  check: () => void;
};

export function usePaySettling(): PaySettling {
  const location = useLocation();
  const paid = new URLSearchParams(location.search).get("paid") === "1";
  // Latched: closing the "What next" sheet drops ?paid=1, but the cart must still catch up.
  const [returnedAt, setReturnedAt] = useState<number | null>(() => (paid ? Date.now() : null));
  const [sellerId, setSellerId] = useState<string | null>(() => (paid ? payingSeller() : null));
  // H3 (audit 11-08): the buyer is back from Stripe's page, paid or not (cancel_url carries back=1).
  useEffect(() => { trackStripeReturn(location.search); }, [location.search]);
  useEffect(() => {
    if (paid && returnedAt === null) {
      setReturnedAt(Date.now());
      setSellerId(payingSeller());
    }
  }, [paid, returnedAt]);
  // DEC-153 / FTU-0781 / FTU-1079: ?back=1 is latched into a notice and then dropped from the address.
  const [, setParams] = useSearchParams();
  const backParam = new URLSearchParams(location.search).get("back") === "1";
  const [back, setBack] = useState(backParam);
  useEffect(() => {
    if (!backParam) return;
    setBack(true);
    setParams((p) => { const n = new URLSearchParams(p); n.delete("back"); return n; }, { replace: true });
  }, [backParam, setParams]);
  useEffect(() => {
    const off = () => setBack(false);
    window.addEventListener(PAY_TAP_EVENT, off);
    return () => window.removeEventListener(PAY_TAP_EVENT, off);
  }, []);
  const qc = useQueryClient();
  useEffect(() => {
    // Never the saved cache: the cart, the orders and their handovers are all read again.
    if (returnedAt !== null) void qc.invalidateQueries({ queryKey: ["declutter"] });
  }, [qc, returnedAt]);
  const cart = useQuery({
    queryKey: ["declutter", "my-cart"],
    queryFn: fetchMyCart,
    enabled: returnedAt !== null,
    refetchInterval: (q) =>
      returnedAt !== null && !settledBy(q.state.data, q.state.dataUpdatedAt, returnedAt, sellerId) ? SETTLE_POLL_MS : false,
  });
  const settled = returnedAt === null || settledBy(cart.data, cart.dataUpdatedAt, returnedAt, sellerId);
  const [slow, setSlow] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (returnedAt === null || settled) return;
    const t = setTimeout(() => setSlow(true), Math.max(0, returnedAt + SETTLE_SLOW_MS - Date.now()));
    const g = setTimeout(() => setGaveUp(true), Math.max(0, returnedAt + SETTLE_GIVE_UP_MS - Date.now()));
    return () => { clearTimeout(t); clearTimeout(g); };
  }, [returnedAt, settled]);
  useEffect(() => {
    if (returnedAt !== null && settled) forgetPaying();
  }, [returnedAt, settled]);
  return {
    // FTUD-317: Pay stays off while "Don't pay again" shows. A known checkout waits until the cart shows it paid; an
    // unknown one too, up to SETTLE_GIVE_UP_MS.
    settling: !settled && !(gaveUp && sellerId === null),
    sellerId,
    slow,
    back: back && returnedAt === null,
    check: () => void cart.refetch(),
  };
}

/** What the buyer sees on the return while the payment settles. */
export function PaySettlingNotice({ s, holdBy }: { s: PaySettling; /** The checkout's end (ISO), for the "still held until" half of the back notice. */ holdBy?: string }) {
  if (!s.settling && s.back) {
    // DEC-153: Back from Stripe's page without paying: say it plainly, and how long the hold lasts.
    return (
      <div role="status" data-pay-back="" className="rounded-2xl border border-border bg-card p-4 text-ds-13">
        <p className="font-semibold">{holdBy ? t("dbuy.back.held", { by: orderWhen(holdBy) }) : t("dbuy.back.plain")}</p>
      </div>
    );
  }
  if (!s.settling) return null;
  return (
    <div role="status" data-pay-settling={s.slow ? "slow" : ""} className="rounded-2xl border border-border bg-card p-4 text-ds-13">
      <p className="font-semibold">{wordInLang("ip.paid", "Payment received.")}</p>
      <p className="mt-1 text-muted-foreground">
        {s.slow
          ? wordInLang("ip.paidSlow", "Confirming it is taking longer than usual. Don't pay again: the order moves to Buying once it's confirmed.")
          : wordInLang("ip.paidConfirming", "We're confirming your order. This takes a few seconds.")}
      </p>
      {/* Not an error screen (nothing failed; the card was charged): a plain notice with a way to look again. */}
      {s.slow && (
        <Button type="button" variant="outline" size="sm" onClick={s.check} className="mt-3 text-ds-13 font-semibold">
          {wordInLang("ip.paidCheckAgain", "Check again")}
        </Button>
      )}
    </div>
  );
}
