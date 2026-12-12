/**
 * Vinted vs Declutter part 2 #9 (owner 12-12): the seller card's quiet row of the checks the account really has.
 * Its own module, not sellerBadges.ts: only the seller card reads it, and in sellerBadges it made that file shared by the
 * item page and the seller card, so the bundler moved all of it into declutter-item-deep (+0.6 KB gz on the item page;
 * Q178, scripts/perf/critical-path-budget.json). Guard: src/lib/declutter/sellerChecks.test.ts.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang } from "@/lib/i18n/inLang";

/** Vinted vs Declutter part 2 #9 (owner 12-12): the checks the seller's account really has. Never the ID check (owner:
 * ID is only at offer or hire, never in Declutter). */
export type SellerChecks = { email: boolean; phone: boolean };

/** "Email checked · Phone checked": only the checks that are true; null when there are none (the row shows nothing). */
export function sellerChecksLine(c: SellerChecks | null | undefined): string | null {
  if (!c) return null;
  const parts: string[] = [];
  if (c.email === true) parts.push(wordInLang("ip.check.email", "Email checked"));
  if (c.phone === true) parts.push(wordInLang("ip.check.phone", "Phone checked"));
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** declutter_seller_checks (20261212054844); null before it is deployed, or when the server gives none (block or ban). */
export async function fetchSellerChecks(sellerId: string): Promise<SellerChecks | null> {
  const res = await supabase.rpc("declutter_seller_checks", { p_seller_id: sellerId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_seller_checks")) return null;
  const v = unwrap(res) as unknown as { email?: unknown; phone?: unknown } | null;
  return v && typeof v === "object" ? { email: v.email === true, phone: v.phone === true } : null;
}
