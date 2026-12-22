/**
 * FTU-1696: posting asks for photos, title, price, category, condition and details. Everything else a new listing can
 * change (offers, trades, size, pickup, make it free) sits in this one row, closed until the seller wants it. The line
 * under the heading says what it holds now, so the size (DEC-321: always in sight, it sets the delivery price) and the
 * switches are never a surprise. Its rows stay on the page while closed; `forceOpen` opens it when one needs an answer.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import "@/lib/i18n/enSellForm";
import { t, useLanguage } from "@/lib/i18n/language";

export function SellMoreOptions({ summary, forceOpen = false, children }: { summary: string[]; forceOpen?: boolean; children: ReactNode }) {
  useLanguage();
  const [open, setOpen] = useState(forceOpen);
  const id = useId();
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  return (
    <li data-sell-more={open ? "open" : "closed"}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full items-center gap-3 px-4 py-3.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-ds-15 font-semibold text-foreground">{t("sf.moreOptions")}</span>
          {!open && summary.length > 0 && <span className="block text-ds-14 text-muted-foreground [overflow-wrap:anywhere]" data-sell-more-summary="">{summary.join(" · ")}</span>}
        </span>
        <ChevronDown aria-hidden="true" className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <ul id={id} hidden={!open} className="divide-y divide-border border-t border-border">{children}</ul>
    </li>
  );
}
