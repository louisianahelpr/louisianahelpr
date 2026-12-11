import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";

/**
 * DEC-299: what each seller debt on Money is for. The debt rows themselves only expose id and remaining_cents, so the
 * kind and the named items of a refunded sale come from declutter_my_fee_debts (the caller's own open debts). A read
 * that fails gives an empty map: the line then says the plain kind of debt, as it did before.
 */
export type FeeDebtName = { kind: string | null; items: string | null };

export async function fetchFeeDebtNames(): Promise<Record<string, FeeDebtName>> {
  const { data, error } = await supabase.rpc("declutter_my_fee_debts");
  if (error || !data) return {};
  return Object.fromEntries(data.map((r) => [r.id, { kind: r.source_kind, items: r.items }]));
}

export function useFeeDebtNames(enabled: boolean) {
  const { user } = useCurrentUser();
  const uid = user?.id;
  return useQuery({ queryKey: ["money", "fee-debt-names", uid], enabled: enabled && !!uid, staleTime: 60_000, queryFn: fetchFeeDebtNames });
}
