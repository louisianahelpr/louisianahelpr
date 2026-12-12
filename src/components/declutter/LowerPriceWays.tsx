/**
 * FTUD-276: seven price tools sit in different places (Change price, evening drops, offer to savers, auto-offer to
 * savers, Answer offers for me, the shop-wide sale, make it free). This is the one place that says what each does,
 * folded into a single row in Manage listing's Price group so it never crowds the everyday rows.
 */
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";
import "@/lib/i18n/enDeclTop5";
import { t } from "@/lib/i18n/language";

export const LOWER_PRICE_WAYS = [
  "dt5.ways.change", "dt5.ways.drops", "dt5.ways.savers", "dt5.ways.auto", "dt5.ways.answer", "dt5.ways.sale", "dt5.ways.free",
] as const;

export function LowerPriceWays() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li data-lower-price-ways="">
      <ListRow variant="flush" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        trailing={<ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />}>
        <span className="min-w-0 flex-1">
          <span className="block text-ds-15 font-semibold">{t("dt5.ways.title")}</span>
          <span className="block text-ds-13 text-muted-foreground">{t("dt5.ways.body")}</span>
        </span>
      </ListRow>
      {open && (
        <ul id={id} className="space-y-2 px-4 pb-3 text-ds-13 text-muted-foreground" data-lower-price-ways-list="">
          {LOWER_PRICE_WAYS.map((k) => <li key={k}>{t(k)}</li>)}
        </ul>
      )}
    </li>
  );
}
