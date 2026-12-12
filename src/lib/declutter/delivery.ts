/**
 * Declutter slice 5, Helpr delivery (docs/specs/declutter-auctions.md rows 29,
 * 30, 38, 40-43): the price shown before checkout and the buyer's quote call.
 *
 * The SERVER prices every delivery (declutter_helpr_delivery_cents in
 * 20261211182617): the drop-off address is geocoded
 * by the declutter-checkout edge function and the fee is frozen on the order
 * at checkout. This file only mirrors the formula to explain it, and must
 * agree with the SQL (src/lib/helprTasks/api.test.ts, src/test/pglite/declutterDeliveryFlat.pglite.mjs).
 */
import { supabase } from "@/integrations/supabase/client";
import type { DeliverySize } from "@/lib/declutter/api";
import { roundPayoutDownCents } from "../../../supabase/functions/_shared/money";

/**
 * The delivery fee for one checkout, to one door, at any distance (owner 2026-12-11): $5, or $50 when any item is large
 * or extra large. Never an add-on per item or per mile.
 */
export const DELIVERY_PRICE_CENTS: Record<DeliverySize, number> = { small: 500, large: 5000, xl: 5000 };

export function deliveryPriceCents(sizes: readonly DeliverySize[]): number {
  return Math.max(DELIVERY_PRICE_CENTS.small, ...sizes.map((s) => DELIVERY_PRICE_CENTS[s] ?? 0));
}

/**
 * What the Helpr takes home from a delivery fee: jobs' flat fee 5% + 70c comes
 * out of it (row 42), then the payout is rounded DOWN to the whole dollar and
 * the platform keeps the cents (owner 2026-10-21, the Jobs rule Q236). Mirrors
 * helpr_payout_round_down_cents(pay - helpr_task_fee_cents(pay)) in SQL.
 */
export function helprTakeHomeCents(payCents: number): number {
  const pay = Math.max(0, Math.round(payCents));
  if (pay === 0) return 0;
  return roundPayoutDownCents(pay - Math.min(pay, Math.round((pay * 5) / 100) + 70));
}

export interface DeliveryQuote {
  road_miles: number;
  size: DeliverySize;
  delivery_cents: number;
  base_cents: number;
  per_mile_cents: number;
  size_cents: number;
  dropoff_area: string;
}

/**
 * FTUD-4: past this many road miles the checkout says Helprs rarely take the trip (the price stays OWN-5's flat one).
 * 60 miles is about an hour each way, the far end of a Baton Rouge to New Orleans run.
 */
export const LONG_TRIP_MILES = 60;

function isQuote(q: unknown): q is DeliveryQuote {
  const x = q as Partial<DeliveryQuote> | null;
  return !!x && Number.isInteger(x.delivery_cents) && Number.isInteger(x.road_miles) && typeof x.size === "string";
}

/**
 * Ask the server to price delivery to `address` for the buyer's cart with one
 * seller. The address is geocoded on the server; nothing is charged. Throws an
 * Error whose message is the server's code (declutterErrorMessage words it).
 */
export async function fetchDeliveryQuote(sellerId: string, address: string): Promise<DeliveryQuote> {
  const { data, error } = await supabase.functions.invoke("declutter-checkout", {
    body: { action: "delivery_quote", seller_id: sellerId, address },
  });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const parsed: { error?: unknown } | null = ctx && typeof ctx.json === "function"
      ? await ctx.clone().json().catch((parseErr: unknown) => {
          // A body that is not JSON carries no code: the generic message is shown.
          console.warn("[declutter] delivery quote error body was not JSON", parseErr);
          return null;
        })
      : null;
    throw new Error(typeof parsed?.error === "string" && parsed.error ? parsed.error : "delivery_check_unavailable");
  }
  const quote = (data as { quote?: unknown } | null)?.quote;
  if (!isQuote(quote)) throw new Error("delivery_check_unavailable");
  return quote;
}
