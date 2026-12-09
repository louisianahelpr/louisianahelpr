/**
 * SHO-444 (deep audit Shops 14#10, folds 14#36 and the Recent orders part of 14#30): Admin > Shops orders' "Find a
 * shop or order" card, read through shops_admin_directory (admin only, read only, 20261207121604).
 *
 *   Search         shop name, owner's or buyer's name, or an order id (or its start). "Hidden shops only" lists the
 *                  hidden ones.
 *   Shops          open / paused / closed / hidden, with the hide date, who hid it and why; active Shops strikes; the
 *                  full ids of its open orders (Copy id). Hide shop… and Show again (AdminShopsHide). View shop only
 *                  while the shop shows: shop_visible_to has no admin branch, so a hidden shop's page is not found.
 *   Recent orders  with no search, the last 50 orders in words, so the "New Shops order" bell lands on something;
 *                  with a search, the orders that match it.
 * Test shops, orders and members never show: the server leaves them out and withoutTestRows drops any is_seed row.
 */
import { useId, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCents } from "@/lib/shops/orders";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { AdminCard } from "./AdminViewShell";
import { withoutTestRows } from "./seedRows";
import { rpcErrorMessage } from "./adminRpcErrorCopy";
import { OrderIdTools } from "./AdminShopsRefundTools";
import { ShopVisibilityButton } from "./AdminShopsHide";
import { SHOP_STATE_WORDS, adminOrderStatusWords, problemWhoAndWhat, readyDay, whenWords, type ProblemLine } from "./adminShopsOrdersWords";

interface DirectoryShop {
  shop_id: string; shop_name: string | null; owner_name: string | null; status: string; hidden_at: string | null;
  hidden_reason: string | null; hidden_by_name: string | null; active_strikes: number; open_order_ids: string[]; is_seed: boolean;
}
interface DirectoryOrder {
  order_id: string; shop_id: string | null; shop_name: string | null; buyer_name: string | null; status: string;
  captured_at: string | null; total_cents: number; ready_date: string | null; is_digital: boolean | null; created_at: string;
  shop_hidden: boolean; lines: ProblemLine[]; is_seed: boolean;
}
interface Directory { shops: DirectoryShop[]; orders: DirectoryOrder[] }

/** null while the server doesn't have shops_admin_directory yet (PGRST202): the card says so instead of "no shops". */
async function fetchDirectory(search: string, hiddenOnly: boolean): Promise<Directory | null> {
  const { data, error } = await supabase.rpc("shops_admin_directory", { p_search: search, p_hidden_only: hiddenOnly });
  if (error && isMissingRpcNamed(error, "shops_admin_directory")) return null;
  if (error) throw Object.assign(new Error(error.message), { userMessage: rpcErrorMessage("shops_admin_directory", error) ?? undefined });
  const d = (data ?? {}) as Partial<Directory>;
  return { shops: withoutTestRows(d.shops ?? []), orders: withoutTestRows(d.orders ?? []) };
}

function strikesWords(n: number): string {
  return n === 0 ? "No active strikes" : n === 1 ? "1 active strike" : `${n} active strikes`;
}

export default function AdminShopsDirectory({ onRecord }: { onRecord: (orderId: string) => void }) {
  const searchId = useId();
  const hiddenId = useId();
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const q = useQuery({
    queryKey: ["admin-shops-directory", search, hiddenOnly],
    queryFn: () => fetchDirectory(search, hiddenOnly),
    meta: { persist: false },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); setSearch(draft.trim()); };

  let body;
  if (q.isLoading) body = <Skeleton className="h-24 w-full" />;
  else if (q.isError) body = <ErrorState variant="inline" title="We couldn't load shops." body={(q.error as Error & { userMessage?: string }).userMessage} onRetry={() => void q.refetch()} />;
  else if (!q.data) body = <p className="text-sm text-muted-foreground">Shop search isn't on the server yet. It shows up after the next update.</p>;
  else {
    const { shops, orders } = q.data;
    body = (
      <div className="space-y-5">
        <section aria-labelledby={`${searchId}-shops`} className="space-y-2">
          <h3 id={`${searchId}-shops`} className="text-sm font-semibold">{hiddenOnly ? "Hidden shops" : search ? "Shops that match" : "Newest shops"}</h3>
          {shops.length === 0 ? <p className="text-sm text-muted-foreground">{hiddenOnly ? "No hidden shops." : "No shops match."}</p> : (
            <ul className="space-y-3">
              {shops.map((s) => (
                <li key={s.shop_id} className="space-y-1 rounded-xl border border-border p-3" data-testid="admin-shops-directory-shop">
                  <p className="text-sm font-semibold [overflow-wrap:anywhere]">{s.shop_name ?? "A shop"} · {SHOP_STATE_WORDS[s.status] ?? s.status}</p>
                  <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Owner: {s.owner_name?.trim() || "a member with no name"} · {strikesWords(s.active_strikes)}</p>
                  {s.status === "hidden" && (
                    <p className="text-sm [overflow-wrap:anywhere]" data-testid="admin-shops-directory-hidden">
                      Hidden{s.hidden_at ? ` ${whenWords(s.hidden_at)}` : ""}{s.hidden_by_name ? ` by ${s.hidden_by_name}` : ""}: {s.hidden_reason ?? "no reason given"}
                    </p>
                  )}
                  {s.open_order_ids.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold">Open orders</p>
                      {s.open_order_ids.map((id) => <OrderIdTools key={id} orderId={id} onRecord={onRecord} />)}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {s.status !== "hidden" && (
                      <Button type="button" size="sm" variant="outline" asChild><Link to={`/shops/${s.shop_id}`}>View shop</Link></Button>
                    )}
                    <ShopVisibilityButton shopId={s.shop_id} shopName={s.shop_name} hidden={s.status === "hidden"} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby={`${searchId}-orders`} className="space-y-2">
          <h3 id={`${searchId}-orders`} className="text-sm font-semibold">{search ? "Orders that match" : "Recent orders"}</h3>
          {!search && <p className="text-xs text-muted-foreground">The last 50 orders, newest first.</p>}
          {orders.length === 0 ? <p className="text-sm text-muted-foreground">{search ? "No orders match." : "No orders yet."}</p> : (
            <ul className="space-y-3">
              {orders.map((o) => (
                <li key={o.order_id} className="space-y-1 rounded-xl border border-border p-3" data-testid="admin-shops-directory-order">
                  <p className="text-sm font-semibold [overflow-wrap:anywhere]">{o.shop_name ?? "A shop"} · {formatCents(o.total_cents)} · {adminOrderStatusWords(o)}</p>
                  <p className="text-sm [overflow-wrap:anywhere]">{problemWhoAndWhat(o)}</p>
                  <p className="text-xs text-muted-foreground">Placed {whenWords(o.created_at)}{o.ready_date ? ` · ready ${readyDay(o.ready_date)}` : ""}</p>
                  <OrderIdTools orderId={o.order_id} onRecord={onRecord} />
                  {o.shop_id && !o.shop_hidden && <Link to={`/shops/${o.shop_id}`} className="text-sm underline">View shop</Link>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <AdminCard title="Find a shop or order" subtitle="Search by shop name, owner, buyer or order id. Hide a shop or show a hidden one again.">
      <div className="space-y-4">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2" role="search">
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor={searchId}>Shop, owner, buyer or order id</Label>
            <Input id={searchId} value={draft} maxLength={100} onChange={(e) => setDraft(e.target.value)} />
          </div>
          <Button type="submit" size="sm" className="btn-grad-primary">Search</Button>
          {search && <Button type="button" size="sm" variant="outline" onClick={() => { setDraft(""); setSearch(""); }}>Clear</Button>}
        </form>
        <label htmlFor={hiddenId} className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm font-medium">
          <Checkbox id={hiddenId} checked={hiddenOnly} onCheckedChange={(v) => setHiddenOnly(v === true)} />
          Hidden shops only
        </label>
        {body}
      </div>
    </AdminCard>
  );
}
