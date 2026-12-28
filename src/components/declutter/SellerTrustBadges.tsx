/**
 * The seller's badges on the item page's seller card (owner 11-07, after reviewing Vinted; our own look): small
 * chips under the name, each from real data with an honest bar (src/lib/declutter/sellerBadges.ts), none at all when
 * nothing clears its bar. Read only after the page has painted (`after`), never in the item's loading gate.
 * "More from this seller" is the same read (and key) as the row under the item, so "Lists often" costs nothing extra.
 * Guard: src/test/declutterItemTrust.test.tsx.
 */
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Clock, Layers } from "lucide-react";
import { fetchSellerItems, fetchSellerLiveCount } from "@/lib/declutter/api";
import { fetchActiveBand, fetchOnTimeHandovers, sellerBadges, type SellerBadge } from "@/lib/declutter/sellerBadges";

const ICON: Record<SellerBadge["key"], typeof Clock> = { for_sale: Layers, on_time: CalendarClock, active: Clock };

export function SellerTrustBadges({ sellerId, itemId, after }: { sellerId: string; itemId: string; after: boolean }) {
  const more = useQuery({ queryKey: ["declutter", "more-from-seller", sellerId, itemId], queryFn: () => fetchSellerItems(sellerId, itemId), enabled: after });
  const onTime = useQuery({ queryKey: ["declutter", "seller-on-time", sellerId], queryFn: () => fetchOnTimeHandovers(sellerId), enabled: after, staleTime: 10 * 60_000 });
  const seen = useQuery({ queryKey: ["declutter", "seller-active-band", sellerId], queryFn: () => fetchActiveBand(sellerId), enabled: after, staleTime: 60_000 });
  // DBU-06: the row stops at 12, so the badge said "13 items for sale" under "267 more items". A full row asks for the real
  // number, with the line's own read and key (useBundleSummary), and shows no count until it is in.
  const full = (more.data?.length ?? 0) >= 12;
  const total = useQuery({ queryKey: ["declutter", "seller-live-count", sellerId, itemId], queryFn: () => fetchSellerLiveCount(sellerId, itemId), enabled: after && full });
  // A failed or unfinished read shows no badge (a missing badge is never a claim).
  const badges = sellerBadges({
    othersForSale: full ? total.data ?? null : more.data ? more.data.filter((r) => r.status === "live" || r.status === "reserved").length : null,
    onTime: onTime.data ?? null,
    activeBand: seen.data ?? null,
  });
  if (badges.length === 0) return null;
  return (
    <span data-seller-badges="" className="mt-1 flex flex-wrap gap-1.5">
      {badges.map((b) => {
        const Icon = ICON[b.key];
        return (
          <span key={b.key} data-seller-badge={b.key} className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--bark)/0.08)] px-2 py-0.5 text-ds-11 font-semibold text-foreground">
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {b.label}
          </span>
        );
      })}
    </span>
  );
}
