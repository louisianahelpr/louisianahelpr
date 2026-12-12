/**
 * The Declutter fair-price hint (docs/specs/declutter-wanted-price-hint.md,
 * W9-W12): "Most items like this sold for $X-$Y", from OUR completed sales
 * only. Never a made-up number. With no real range, the seller sees one plain
 * garage-sale guide line instead (FTUD-98); a buyer sees nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { fetchPriceHint, priceHintWords, type HintPlace } from "@/lib/declutter/priceHint";
import { useLanguage } from "@/lib/i18n/language";

/**
 * The fair-price hint for one category + condition near a point. `at` null
 * (place unknown) or the switch off: nothing at all.
 */
export default function PriceHint({ category, conditionStars, at, place, buyer = false }: {
  category: string;
  conditionStars: number;
  at: { lat: number; lng: number } | null;
  /** "near_you" only where the point is the member's own (the sell flow); a listing's page says "in this area". */
  place: HintPlace;
  /** DEC-043: a buyer reads the range fee included, like the price above it. */
  buyer?: boolean;
}) {
  const on = useFeature("declutter_price_hint");
  const { t } = useLanguage();
  // Round the point the way the server does (2 decimals), so a moving device
  // fix does not refetch the same answer.
  const lat = at ? Math.round(at.lat * 100) / 100 : null;
  const lng = at ? Math.round(at.lng * 100) / 100 : null;
  const hint = useQuery({
    queryKey: ["declutter", "price-hint", category, conditionStars, lat, lng],
    queryFn: () => fetchPriceHint(category, conditionStars, { lat: lat as number, lng: lng as number }),
    enabled: on && lat !== null && lng !== null && !!category,
    staleTime: 10 * 60_000,
  });
  // A hint is extra help, never a promise: when it cannot load we say nothing
  // rather than a number we do not have (W10). The failed query is reported
  // to error_logs by the app's QueryCache, so it is not silent to us.
  const words = hint.isError ? null : priceHintWords(hint.data, place, buyer);
  if (!on) return null;
  if (!words) {
    // FTUD-98: a real range needs 10+ nearby sales (prod has far fewer), so the seller gets a plain garage-sale guide
    // instead of nothing, once the read is done. Never a number we don't have, and never on a buyer's item page.
    const settled = hint.fetchStatus === "idle";
    if (buyer || place !== "near_you" || !settled) return null;
    return (
      <div className="rounded-[20px] border border-border bg-muted/40 p-3" role="note" aria-label={t("dp.hintAria")} data-price-guide="">
        <p className="text-ds-13 text-foreground">{t("dp.hintGuide")}</p>
      </div>
    );
  }
  return (
    <div className="rounded-[20px] border border-border bg-muted/40 p-3" role="note" aria-label={t("dp.hintAria")}>
      <p className="text-ds-14 font-semibold">{words.headline}</p>
      <p className="text-ds-13 text-muted-foreground">{words.basis}</p>
    </div>
  );
}

