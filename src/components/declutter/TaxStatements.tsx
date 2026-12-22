/**
 * The four sales-tax statements and their one checkbox, on every sell form. Its own file (12-22): in declutterUi.tsx the
 * checkbox (Radix, about 6 KB) loaded with every Declutter page, an item's page and its first screen included.
 */
import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";

/** The four sales-tax confirmations (row 54), asked before every listing. */
export const TAX_STATEMENTS = [
  "I got this item for my own personal or household use (bought, gifted or handed down), not to resell.",
  "I'm not in the business of selling items like this.",
  "I don't sell things often. This is an occasional sale.",
  "I'll keep the item until I hand it over to the buyer.",
] as const;

/**
 * The ONE checkbox under the four statements, on every sell form (owner 2026-10-28: "make these checks 1"; 2026-10-30:
 * "only need to be 1 check box"). One tick records all four attestations (attestItem sends each as true;
 * declutter_attest_item stores each column), so the R.S. 47:305(A) occasional-sale record is unchanged. On a bunch or
 * a move, one tick covers every item in the run.
 */
export const TAX_TICK_LABEL = "All of this is true for what I'm listing";
/** The same promises for a give-away, where nothing is sold (lead's wording, audit single-free #14), one per line (audit 1110 F340). */
const TAX_FREE_STATEMENTS = [
  "I own this.",
  "It's from my own household.",
  "I don't do this as a business.",
  "I'll keep it until it's picked up.",
] as const;

/** The four statements as one short list, and the one checkbox that confirms them. Shared by every sell form. */
export function TaxStatementsCheck({ id, checked, onChange, free = false }: { id: string; checked: boolean; onChange: (on: boolean) => void; free?: boolean }) {
  // Audit 12-1 #5: the promises a Spanish seller ticks are in Spanish (decl.tax.*; the English keys read the constants above).
  const { t } = useLanguage();
  const box = <Checkbox id={id} className="mt-0.5" checked={checked} onCheckedChange={(v) => onChange(v === true)} />;
  // Nothing is sold in a giveaway, so it says so (lead's wording, audit single-free #14), as bullets like the paid form
  // rather than one long line (audit 1110 F340). The server keeps the same record.
  if (free) {
    return (
      <div className="space-y-2" data-tax-statements="free">
        <ul className="list-disc space-y-1 pl-5 text-ds-13 text-foreground">
          {TAX_FREE_STATEMENTS.map((s, i) => <li key={s}>{t(`decl.taxFree.${i + 1}` as MsgKey)}</li>)}
        </ul>
        <div className="flex items-start gap-3 text-ds-14 font-semibold">
          {box}
          <label htmlFor={id} className="min-h-11 flex-1">{t("decl.taxFree.tick")}</label>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2" data-tax-statements="">
      <ul className="list-disc space-y-1 pl-5 text-ds-13 text-foreground">
        {TAX_STATEMENTS.map((s, i) => <li key={s}>{t(`decl.tax.${i + 1}` as MsgKey)}</li>)}
      </ul>
      <div className="flex items-start gap-3 text-ds-14 font-semibold">
        {box}
        <label htmlFor={id} className="min-h-11 flex-1">{t("decl.tax.tick")}</label>
      </div>
    </div>
  );
}
