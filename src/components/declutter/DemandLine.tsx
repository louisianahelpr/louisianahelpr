/**
 * Declutter top 5 #3 (owner 11-19): the item page's "In demand" line ("3 offers this week · 8 people saved this · 12
 * views today"), real counts only, each part past its threshold (demandLines). Nothing shows below them, so a quiet
 * listing reads exactly as before. One small read after the page is up; it never holds the page.
 * #4: the same read says when the listing is in the seller's shop-wide sale ("Shop sale: 20% off until Sun, Nov 23"),
 * only while its price is the sale price (the struck-through listed price is already beside the price).
 */
import { useQuery } from "@tanstack/react-query";
import { Tag, TrendingUp } from "lucide-react";
import { demandLines, fetchItemDemand } from "@/lib/declutter/demand";
import { fetchBumpedUntil, isBumped } from "@/lib/declutter/bump";
import { getLang, t } from "@/lib/i18n/language";

function saleDay(iso: string): string {
  return new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** `offersOn` (deep audit 11-22 #56): the listing's accepts_offers; off, the line never mentions offers. */
export function DemandLine({ itemId, offersOn = true }: { itemId: string; offersOn?: boolean }) {
  const demand = useQuery({ queryKey: ["declutter", "item-demand", itemId], queryFn: () => fetchItemDemand(itemId), staleTime: 60_000 });
  const d = demand.data ?? null;
  const lines = demandLines(d, offersOn);
  // MON-03: a listing whose seller paid to show first says so on its own page too, as its Browse card does.
  const bump = useQuery({ queryKey: ["declutter", "bumped", itemId], queryFn: () => fetchBumpedUntil({ itemId }), staleTime: 60_000 });
  const ad = isBumped({ bumped_until: bump.data?.get(itemId) ?? null });
  const sale = d?.sale_pct && d.sale_ends_at ? { pct: d.sale_pct, when: saleDay(d.sale_ends_at) } : null;
  if (lines.length === 0 && !sale && !ad) return null;
  const words = lines.map((l) => (l.key === "offers" ? t("ip.demand.offers", { n: l.n }) : l.key === "saves" ? t("ip.demand.saves", { n: l.n }) : t("ip.demand.views", { n: l.n })));
  return (
    <>
      {ad && <p data-item-ad="" className="text-ds-13 text-muted-foreground">{t("ip.ad")}</p>}
      {sale && (
        <p data-item-sale="" className="flex items-start gap-1.5 text-ds-13 font-semibold text-[hsl(var(--sienna-ink))]">
          <Tag className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{t("ip.sale", sale)}</span>
        </p>
      )}
      {lines.length > 0 && (
        <p data-item-demand="" className="flex items-start gap-1.5 text-ds-13 font-medium text-[hsl(var(--sienna-ink))]">
          <TrendingUp className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span><span className="sr-only">{t("ip.demand.label")}: </span>{words.join(" · ")}</span>
        </p>
      )}
    </>
  );
}
