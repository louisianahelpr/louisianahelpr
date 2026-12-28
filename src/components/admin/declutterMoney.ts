/**
 * ADM-09 (audit 2026-12-27): Declutter in the owner's money. The home, Analytics and the export all add up the same lines,
 * one for each paid sale and each paid bump (admin_declutter_money, migration 20261228101748; real members only). A failed
 * read throws, so a screen says its numbers may be wrong; it never adds a silent zero.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

export interface DeclutterMoneyLine {
  kind: "sale" | "bump";
  id: string;
  at: string;
  seller_id: string | null;
  buyer_id: string | null;
  status: string;
  items_cents: number;
  delivery_cents: number;
  tax_cents: number;
  /** What the buyer (or, for a bump, the seller) paid. */
  charged_cents: number;
  refunded_cents: number;
  /** What Louisiana Helpr kept, before Stripe's card cost. */
  fees_cents: number;
}
export interface DeclutterMoney { lines: DeclutterMoneyLine[]; active: string[] }

export async function fetchDeclutterMoney(): Promise<DeclutterMoney> {
  const res = await supabase.rpc("admin_declutter_money");
  // Before the migration is live there is no real Declutter sale to miss (0 on production, 2026-12-28).
  if (isMissingRpcNamed(res.error, "admin_declutter_money")) return { lines: [], active: [] };
  return unwrap(res) as unknown as DeclutterMoney;
}

/** The same read as { data, error }, for a loader that reports each failed read and keeps the rest. */
export const readDeclutterMoney = (): Promise<{ data: DeclutterMoney | null; error: unknown }> =>
  fetchDeclutterMoney().then((data) => ({ data, error: null }), (error: unknown) => ({ data: null, error }));

/** Dollars, over the lines paid from `from` up to (not at) `to`. Either may be left out. */
export function declutterTotals(lines: readonly DeclutterMoneyLine[], from?: string, to?: string) {
  const fit = lines.filter((l) => (!from || Date.parse(l.at) >= Date.parse(from)) && (!to || Date.parse(l.at) < Date.parse(to)));
  const sum = (pick: (l: DeclutterMoneyLine) => number) => fit.reduce((n, l) => n + pick(l), 0) / 100;
  return {
    collected: sum((l) => l.charged_cents),
    fees: sum((l) => l.fees_cents),
    refunded: sum((l) => l.refunded_cents),
    sales: fit.filter((l) => l.kind === "sale").length,
    bumps: fit.filter((l) => l.kind === "bump").length,
  };
}
