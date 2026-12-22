/**
 * SHO-301 (owner 2026-12-22): part of the price an admin gave back on a finished order, from shops_my_order_refund_parts
 * (20261222200304). The buyer reads what they get and whether it is on its way; the shop reads what its pay went down by
 * and where it comes from. Read only for a handed-over order: no part goes back before that. A read that fails shows
 * nothing here, since both sides also got a notice with the amount.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";
import { formatCents, type ShopOrder } from "@/lib/shops/orders";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

interface PartRow { id: string; created_at: string; items_cents: number; refund_cents: number | null; status: string; from_next_pay: boolean }

async function fetchParts(orderId: string): Promise<PartRow[]> {
  const res = await supabase.rpc("shops_my_order_refund_parts", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "shops_my_order_refund_parts")) return [];
  const rows = unwrap(res) as PartRow[] | null;
  return Array.isArray(rows) ? rows : [];
}

export default function ShopOrderPartRefundLine({ order, side }: { order: Pick<ShopOrder, "id" | "handed_over_at">; side: "buyer" | "shop" }) {
  const { t } = useLanguage();
  const { data } = useQuery({
    queryKey: ["shop-order-refund-parts", order.id],
    queryFn: () => fetchParts(order.id),
    enabled: !!order.handed_over_at,
    staleTime: 5 * 60_000,
  });
  if (!data?.length) return null;
  return (
    <>
      {data.map((r) => (
        <p key={r.id} className="text-ds-13" data-testid="shop-order-part-refund-line">
          {side === "buyer"
            ? r.status === "succeeded"
              ? t("sho.part.buyerSent", { amount: formatCents(r.refund_cents ?? 0) })
              : t("sho.part.buyerSending", { amount: formatCents(r.refund_cents ?? 0) })
            : r.from_next_pay
              ? t("sho.part.shopNextPay", { amount: formatCents(r.items_cents) })
              : t("sho.part.shopLess", { amount: formatCents(r.items_cents) })}
        </p>
      ))}
    </>
  );
}
