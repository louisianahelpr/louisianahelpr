import type { MsgKey } from "@/lib/i18n/en";

/**
 * SHO-478 (Shops audit 15#26, FTU-0609): delete-own-account answers 409 when the member still has open work or money
 * moving (findActiveWork, findFeeDebtOwed). That used to end in a toast gone in about 4 seconds, in English, with no
 * way to the thing blocking it. The dialog now keeps it on screen: words by the server's `code` (both languages), and
 * a button to the screen that clears it. A refusal with no known code (an older deploy) shows the server's sentence.
 */
type DeleteRefusalCode = "job" | "series" | "declutter" | "declutter_held" | "shops" | "shop_payout" | "money_owed" | "fee_owed" | "home_deposit";

export interface DeleteRefusal {
  code: DeleteRefusalCode | null;
  /**
   * The member's side, so the button opens the right list (FTU-0609). "shops" and "declutter_held": buyer or seller.
   * "job" and "series": poster (they posted it) or worker (they are the Helpr).
   */
  side: DeleteRefusalSide | null;
  /** DEC-508: which Declutter check blocked, for its own words. */
  why?: DeleteRefusalWhy | null;
  /** FTUD-56: the Declutter order that blocks it, so the button opens that order. */
  orderId?: string | null;
  /** The server's own sentence, shown only when the code is unknown. */
  message: string;
}

type DeleteRefusalWhy = "cart_buyer" | "cart_seller" | "payout" | "payout_failed" | "problem" | "refund" | "refund_declined" | "delivery" | "raise";

const WHYS: readonly DeleteRefusalWhy[] = ["cart_buyer", "cart_seller", "payout", "payout_failed", "problem", "refund", "refund_declined", "delivery", "raise"];

const WHY_BODY: Readonly<Record<DeleteRefusalWhy, MsgKey>> = {
  cart_buyer: "deleteRefusal.declutterCartBuyer",
  cart_seller: "deleteRefusal.declutterCartSeller",
  payout: "deleteRefusal.declutterPayout",
  payout_failed: "deleteRefusal.declutterPayoutFailed",
  delivery: "deleteRefusal.declutterDelivery",
  raise: "deleteRefusal.declutterRaise",
  problem: "deleteRefusal.declutterProblem",
  refund: "deleteRefusal.declutterRefund",
  refund_declined: "deleteRefusal.declutterRefundDeclined",
};

type DeleteRefusalSide = "buyer" | "seller" | "poster" | "worker";

const SIDES: readonly DeleteRefusalSide[] = ["buyer", "seller", "poster", "worker"];

const CODES: readonly DeleteRefusalCode[] = ["job", "series", "declutter", "declutter_held", "shops", "shop_payout", "money_owed", "fee_owed", "home_deposit"];

/** A 409 from delete-own-account as a refusal; null for any other failure (those stay a toast to retry). */
export function readDeleteRefusal(err: unknown, body: Record<string, unknown> | null, message: string): DeleteRefusal | null {
  const ctx = (err as { context?: unknown } | null)?.context;
  const status = ctx instanceof Response ? ctx.status : (err as { status?: unknown } | null)?.status;
  if (status !== 409) return null;
  const code = typeof body?.code === "string" && (CODES as readonly string[]).includes(body.code) ? (body.code as DeleteRefusalCode) : null;
  const side = typeof body?.side === "string" && (SIDES as readonly string[]).includes(body.side) ? (body.side as DeleteRefusalSide) : null;
  const why = typeof body?.why === "string" && (WHYS as readonly string[]).includes(body.why) ? (body.why as DeleteRefusalWhy) : null;
  const orderId = typeof body?.order_id === "string" && /^[0-9a-f-]{36}$/i.test(body.order_id) ? body.order_id : null;
  return { code, side, why, orderId, message };
}

/** A Helpr's job (or held series dates) is on Working; the poster's, or an older deploy with no side, on Posted. */
function jobsTab(side: DeleteRefusalSide | null): string {
  return side === "worker" ? "/jobs?tab=working" : "/jobs?tab=posted";
}

/** FTUD-56: the order on the member's own tab (Buying or Selling). */
function orderLink(side: DeleteRefusalSide | null, orderId: string): string {
  return `/declutter?tab=${side === "buyer" ? "buying" : "selling"}&order=${orderId}`;
}

/** FTUD-56: each Declutter case its own button: the order when the server named one, else the screen that clears it. */
function declutterWhyAction(r: DeleteRefusal): { label: MsgKey; to: string } {
  switch (r.why) {
    case "payout_failed": return { label: "deleteRefusal.fixBank", to: "/profile?tab=earnings&focus=bank" };
    case "payout": return { label: "deleteRefusal.openEarnings", to: "/profile?tab=earnings" };
    case "delivery": return { label: "deleteRefusal.openDeliveries", to: "/declutter?tab=deliver" };
    case "cart_buyer": return { label: "deleteRefusal.openCart", to: "/declutter?tab=buying" };
    case "cart_seller": return { label: "deleteRefusal.openSelling", to: "/declutter?tab=selling" };
    default:
      // problem, refund, refund_declined, raise: the order itself when known.
      return r.orderId
        ? { label: "deleteRefusal.openOrder", to: orderLink(r.side, r.orderId) }
        : { label: "deleteRefusal.openDeclutter", to: r.side === "buyer" ? "/declutter?tab=buying" : "/declutter?tab=selling" };
  }
}

/** The words and the one button for a refusal. */
export function deleteRefusalView(r: DeleteRefusal): { body: MsgKey | null; action: { label: MsgKey; to: string } | null } {
  switch (r.code) {
    case "shops":
      return r.side === "seller"
        ? { body: "deleteRefusal.shopsSeller", action: { label: "deleteRefusal.openShopDashboard", to: "/shops/dashboard" } }
        : { body: "deleteRefusal.shopsBuyer", action: { label: "deleteRefusal.openMyOrders", to: "/shops/orders" } };
    case "shop_payout":
      return { body: "deleteRefusal.shopPayout", action: { label: "deleteRefusal.openShopDashboard", to: "/shops/dashboard" } };
    case "series":
      return { body: "deleteRefusal.series", action: { label: "deleteRefusal.openMyJobs", to: jobsTab(r.side) } };
    case "job":
      return { body: "deleteRefusal.job", action: { label: "deleteRefusal.openMyJobs", to: jobsTab(r.side) } };
    case "declutter":
      // A Declutter sale not held yet, or a Helpr delivery (task, pay, a pay raise) still running: not a job.
      if (r.why) return { body: WHY_BODY[r.why], action: declutterWhyAction(r) };
      return { body: "deleteRefusal.declutter", action: { label: "deleteRefusal.openDeclutter", to: "/declutter" } };
    case "declutter_held":
      return { body: "deleteRefusal.declutterHeld", action: r.orderId
        ? { label: "deleteRefusal.openOrder", to: orderLink(r.side, r.orderId) }
        : { label: "deleteRefusal.openDeclutter", to: r.side === "seller" ? "/declutter?tab=selling" : "/declutter?tab=buying" } };
    case "money_owed":
      return { body: "deleteRefusal.moneyOwed", action: { label: "deleteRefusal.openEarnings", to: "/profile?tab=earnings" } };
    case "fee_owed":
      return { body: "deleteRefusal.feeOwed", action: { label: "deleteRefusal.openEarnings", to: "/profile?tab=earnings" } };
    case "home_deposit":
      return { body: "deleteRefusal.homeDeposit", action: { label: "deleteRefusal.openHomes", to: "/rentals?tab=own" } };
    default:
      return { body: null, action: null };
  }
}
