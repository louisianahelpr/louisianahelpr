/**
 * Vinted vs Declutter part 2 #9 (owner 12-12): the seller card's quiet row of the checks the account really has
 * ("Email checked · Phone checked"), from declutter_seller_checks. Declutter only; nothing while loading, on a failed
 * read, or when the account has no check. Never the ID check (owner: ID is only at offer or hire, never in Declutter).
 * Its own lazy chunk, not inline in DeclutterSellerCard: inline it put the item page 0.10 KB gz over its critical-path
 * budget once main's vd-1211 train landed (Q178, scripts/perf/critical-path-budget.json; the budget is never raised).
 */
import { useQuery } from "@tanstack/react-query";
import { fetchSellerChecks, sellerChecksLine } from "@/lib/declutter/sellerChecks";

export default function SellerChecksRow({ sellerId }: { sellerId: string }) {
  const checks = useQuery({
    queryKey: ["declutter", "seller-checks", sellerId],
    queryFn: () => fetchSellerChecks(sellerId),
    staleTime: 5 * 60_000,
  });
  const line = sellerChecksLine(checks.data);
  return line ? <span data-seller-checks="" className="block truncate text-ds-11 text-muted-foreground">{line}</span> : null;
}
