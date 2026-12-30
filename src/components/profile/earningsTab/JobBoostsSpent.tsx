import { Link } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import type { PurchaseRow } from "@/lib/declutter/purchaseSpend";
import { formatCents } from "./earningsTabHelpers";
import { moneyNote, moneyShortDate } from "./moneyWords";

/** Owner 2026-12-30 (question 27): the Spent half's "Job boosts", each what the card paid less what came back, opening its job. */
export function JobBoostsSpent({ boosts }: { boosts: readonly PurchaseRow[] }) {
  const { t, lang } = useLanguage();
  if (boosts.length === 0) return null;
  return (
    <div className="space-y-3" data-spent-boosts="">
      <h3 className="font-display font-bold leading-tight text-ds-17 pt-1" style={{ color: "hsl(var(--ink-deep))" }}>
        {t("mny.s.boosts")}
      </h3>
      {boosts.map((b) => (
        <Link key={b.id} to={b.to ?? "/posts"} data-spent-boost="" className="rounded-ds-md liquid-glass p-3.5 flex items-start justify-between gap-3 min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <div className="flex-1 min-w-0">
            <h4 className="font-display font-bold leading-tight truncate text-ds-15" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }} title={b.title}>
              {b.title}
            </h4>
            <p className="font-sans text-ds-12 mt-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {moneyShortDate(new Date(b.ms), lang)}{moneyNote(b.note, lang)}
            </p>
          </div>
          <p className="font-sans font-bold tabular-nums text-ds-16 shrink-0" style={{ color: "hsl(var(--ink-deep))" }}>
            {formatCents(b.cents)}
          </p>
        </Link>
      ))}
    </div>
  );
}
