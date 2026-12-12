/**
 * VD-3 (owner 12-11): "Recently sold near you", up to 3 Declutter sales of the same category and condition, each with
 * its sold price, under the sell form's price. Renders NOTHING when there are none, when the place is unknown, when
 * the switch is off or the request fails: no placeholder, never a made-up number. Sell forms only (never the item page).
 */
import { useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { formatPrice } from "@/lib/declutter/distance";
import { fetchRecentSold } from "@/lib/declutter/recentSold";
import "@/lib/i18n/enSellForm";
import { useLanguage } from "@/lib/i18n/language";

export default function RecentSold({ category, conditionStars, at }: {
  category: string;
  conditionStars: number;
  at: { lat: number; lng: number } | null;
}) {
  const on = useFeature("declutter_price_hint");
  const { t } = useLanguage();
  // Rounded the way the server rounds, so a moving device fix does not refetch the same answer.
  const lat = at ? Math.round(at.lat * 10) / 10 : null;
  const lng = at ? Math.round(at.lng * 10) / 10 : null;
  const sold = useQuery({
    queryKey: ["declutter", "recent-sold", category, conditionStars, lat, lng],
    queryFn: () => fetchRecentSold(category, conditionStars, { lat: lat as number, lng: lng as number }),
    enabled: on && lat !== null && lng !== null && !!category,
    staleTime: 10 * 60_000,
  });
  // Extra help, never a promise: a failed load shows nothing (the app's QueryCache reports it to error_logs).
  if (!on || sold.isError || !sold.data?.length) return null;
  return (
    <div className="rounded-[20px] border border-border bg-muted/40 p-3" role="note" aria-label={t("sf.soldHead")} data-recent-sold="">
      <p className="text-ds-14 font-semibold">{t("sf.soldHead")}</p>
      <ul className="mt-1 space-y-0.5">
        {sold.data.map((s, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3 text-ds-14">
            <span className="min-w-0 truncate text-foreground" title={s.title}>{s.title}</span>
            <span className="shrink-0 font-semibold text-foreground">{formatPrice(s.price_cents)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-ds-13 text-muted-foreground">{t("sf.soldBasis")}</p>
    </div>
  );
}
