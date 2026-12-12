/**
 * VD-7 (owner 12-11): when the seller's bundle discount is on, the price field says so ("Buy 2+, N% off") with a link
 * to change it in Settings > Listing defaults. Off, loading or failed: nothing shows (the rule itself lives there).
 */
import { Link } from "react-router-dom";
import { useSellBundlePct } from "@/lib/declutter/sellBundlePct";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";

export function SellBundleLine() {
  const pct = useSellBundlePct();
  if (!pct) return null;
  return (
    <p className="text-ds-13 text-muted-foreground" data-sell-bundle="">
      {t("decl.bundle.sellLine", { p: pct })}{" "}
      <Link to="/declutter/settings?from=sell" className="font-semibold text-[hsl(var(--sage-ink))] underline" data-sell-bundle-change="">
        {t("decl.bundle.change")}
      </Link>
    </p>
  );
}
