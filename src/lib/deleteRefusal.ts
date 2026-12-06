import type { MsgKey } from "@/lib/i18n/en";

/**
 * SHO-478 (Shops audit 15#26, FTU-0609): delete-own-account answers 409 when the member still has open work or money
 * moving (findActiveWork, findFeeDebtOwed). That used to end in a toast gone in about 4 seconds, in English, with no
 * way to the thing blocking it. The dialog now keeps it on screen: words by the server's `code` (both languages), and
 * a button to the screen that clears it. A refusal with no known code (an older deploy) shows the server's sentence.
 */
export type DeleteRefusalCode = "job" | "series" | "declutter" | "declutter_held" | "shops" | "shop_payout" | "money_owed" | "fee_owed";

export interface DeleteRefusal {
  code: DeleteRefusalCode | null;
  /** For "shops": the member's side of the order (buyer, or the shop). */
  side: "buyer" | "seller" | null;
  /** The server's own sentence, shown only when the code is unknown. */
  message: string;
}

const CODES: readonly DeleteRefusalCode[] = ["job", "series", "declutter", "declutter_held", "shops", "shop_payout", "money_owed", "fee_owed"];

/** A 409 from delete-own-account as a refusal; null for any other failure (those stay a toast to retry). */
export function readDeleteRefusal(err: unknown, body: Record<string, unknown> | null, message: string): DeleteRefusal | null {
  const ctx = (err as { context?: unknown } | null)?.context;
  const status = ctx instanceof Response ? ctx.status : (err as { status?: unknown } | null)?.status;
  if (status !== 409) return null;
  const code = typeof body?.code === "string" && (CODES as readonly string[]).includes(body.code) ? (body.code as DeleteRefusalCode) : null;
  const side = body?.side === "seller" ? "seller" : body?.side === "buyer" ? "buyer" : null;
  return { code, side, message };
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
      return { body: "deleteRefusal.series", action: { label: "deleteRefusal.openMyJobs", to: "/jobs?tab=posted" } };
    case "job":
      return { body: "deleteRefusal.job", action: { label: "deleteRefusal.openMyJobs", to: "/jobs?tab=posted" } };
    case "declutter":
      // A Declutter sale not held yet, or a Helpr delivery (task, pay, a pay raise) still running: not a job.
      return { body: "deleteRefusal.declutter", action: { label: "deleteRefusal.openDeclutter", to: "/declutter" } };
    case "declutter_held":
      return { body: "deleteRefusal.declutterHeld", action: { label: "deleteRefusal.openDeclutter", to: "/declutter?tab=buying" } };
    case "money_owed":
      return { body: "deleteRefusal.moneyOwed", action: { label: "deleteRefusal.openEarnings", to: "/profile?tab=earnings" } };
    case "fee_owed":
      return { body: "deleteRefusal.feeOwed", action: { label: "deleteRefusal.openEarnings", to: "/profile?tab=earnings" } };
    default:
      return { body: null, action: null };
  }
}
