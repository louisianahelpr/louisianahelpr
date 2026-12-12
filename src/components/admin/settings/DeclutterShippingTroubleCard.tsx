/**
 * FTUD-62 (first-time-user Declutter audit 12-11): Admin > Declutter "Shipping trouble". Paid shipped orders where the
 * label couldn't be made, the ship-by time passed with no carrier scan, or the parcel has had no tracking update for 5
 * days. Each links to Find an order (tracking, ship-by and delivery proof there) and to USPS tracking. Read only, from
 * declutter_admin_shipping_trouble (20261212024256, admin only, test data left out unless asked). Hidden while
 * declutter_shipping is off for this admin, and before the read is on the server.
 */
import { useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { fetchShippingTrouble, TROUBLE_WORDS, trackingWords, uspsTrackingUrl } from "@/lib/declutter/adminShipping";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { AdminCard } from "../AdminViewShell";

export function DeclutterShippingTroubleCard({ includeTest = false }: { includeTest?: boolean }) {
  const on = useFeature("declutter_shipping");
  const list = useQuery({
    queryKey: ["declutter", "admin-shipping-trouble", includeTest ? "with-test" : "real-only"],
    queryFn: () => fetchShippingTrouble(includeTest),
    enabled: on,
  });
  if (!on || list.data === null) return null;
  return (
    <AdminCard title="Shipping trouble" subtitle="Shipped orders that need a look: the label failed, the seller missed the ship-by time, or the parcel hasn't moved in 5 days.">
      {list.isError ? (
        <p className="text-ds-13" role="alert">{declutterErrorMessage(list.error)}</p>
      ) : list.isPending ? (
        <p className="text-ds-13 text-muted-foreground" role="status">Loading…</p>
      ) : list.data.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">No shipping trouble right now.</p>
      ) : (
        <ul className="space-y-2">
          {list.data.map((t) => (
            <li key={t.order_id} className="rounded-xl border border-border p-3 space-y-1 text-ds-13" data-shipping-trouble={t.trouble}>
              <p className="font-semibold">{TROUBLE_WORDS[t.trouble] ?? t.trouble}</p>
              <p className="[overflow-wrap:anywhere]">{t.items} · seller {t.seller_name ?? ADMIN_DELETED_ACCOUNT_LABEL} · since {orderWhen(t.since)}</p>
              <p className="text-muted-foreground">
                {t.tracking_code ? (
                  <>Tracking <a href={uspsTrackingUrl(t.tracking_code)} target="_blank" rel="noopener noreferrer" className="link-standard break-all">{t.tracking_code}</a>: {trackingWords(t.tracking_status)}</>
                ) : "No tracking code"}
              </p>
              <a href={`/admin?view=declutter&find=${encodeURIComponent(t.order_id)}`} className="link-standard text-ds-12">Open order {t.order_id.slice(0, 8)}</a>
            </li>
          ))}
        </ul>
      )}
    </AdminCard>
  );
}
