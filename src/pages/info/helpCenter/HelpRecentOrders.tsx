/**
 * Vinted vs Declutter part 2 #6 (owner 12-12, "Build all 17"): Help starts from your orders, as Vinted's does. A
 * signed-in member's last 3 paid Declutter orders lead the page, each opening that order's card on Buying with its
 * Report a problem (&report=1, useScrollToLinkedOrder). Its own chunk, loaded only for a member, so a guest's Help
 * downloads none of it. Reads only the member's own rows (RLS): declutter_orders and the order's cart lines. Shows
 * nothing while loading, on a failed read, or with no order.
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang as wl } from "@/lib/i18n/inLang";

export interface HelpOrder { id: string; title: string }

/** The order's link: its card on Buying, going on to Report a problem. */
export const helpOrderPath = (orderId: string) => `/declutter?tab=buying&order=${encodeURIComponent(orderId)}&report=1`;

async function fetchHelpRecentOrders(userId: string): Promise<HelpOrder[]> {
  const orders = (unwrap(
    await supabase.from("declutter_orders").select("id, paid_at").eq("buyer_id", userId).not("paid_at", "is", null)
      .order("paid_at", { ascending: false }).limit(3),
  ) ?? []) as { id: string }[];
  if (orders.length === 0) return [];
  const lines = (unwrap(
    await supabase.from("declutter_cart_items").select("order_id, item_title, created_at")
      .eq("buyer_id", userId).in("order_id", orders.map((o) => o.id)).order("created_at", { ascending: true }),
  ) ?? []) as { order_id: string | null; item_title: string | null }[];
  return orders.map((o) => {
    const titles = lines.filter((l) => l.order_id === o.id).map((l) => (l.item_title ?? "").trim()).filter(Boolean);
    const first = titles[0] ?? wl("fd.help.orderReport", "Report a problem");
    const title = titles.length > 1 ? wl("fd.help.orderMore", `${first} and ${titles.length - 1} more`, { title: first, n: titles.length - 1 }) : first;
    return { id: o.id, title };
  });
}

export default function HelpRecentOrders({ userId }: { userId: string }) {
  const orders = useQuery({ queryKey: ["help", "recent-orders", userId], queryFn: () => fetchHelpRecentOrders(userId), staleTime: 60_000 });
  const list = orders.data ?? [];
  if (list.length === 0) return null;
  return (
    <section data-help-orders="" aria-labelledby="help-orders-heading" className="space-y-2">
      <h2 id="help-orders-heading" className="text-ds-17 font-semibold text-foreground">{wl("fd.help.orders", "Your recent orders")}</h2>
      <p className="text-ds-14 text-muted-foreground">{wl("fd.help.ordersBody", "A problem with one? Tap it to report it.")}</p>
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card">
        {list.map((o) => (
          <li key={o.id}>
            <Link to={helpOrderPath(o.id)} data-help-order="" className="flex min-h-12 items-center gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ds-15 font-semibold text-foreground" title={o.title}>{o.title}</span>
                <span className="block text-ds-13 text-muted-foreground">{wl("fd.help.orderReport", "Report a problem")}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
