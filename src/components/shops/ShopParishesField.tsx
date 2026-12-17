/**
 * Edit my shop's "Parishes you serve" (moved out of ShopEditView.tsx for componentSizeRatchet, fix queue 12-03 Q4-75).
 * SHO-057: chips and list rows say "Lafayette Parish" (shv.parishLabel), never the bare stem that reads like a town;
 * the empty line no longer promises a town pick that may not happen; and the 64-row list opens in the page's own scroll
 * (it is already behind "Add other parishes"), not a 192px box inside it.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { PARISHES } from "@/lib/parishes";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";
import "@/lib/i18n/enShopOrders";
import { OptionalMark } from "./OptionalMark";
import { FieldError, SHOP_FORM_LEGEND, type FieldErrors, invalidProps } from "./shopEditForm";

export function ShopParishesField({ parishes, errors, onChange }: {
  parishes: string[];
  errors: FieldErrors;
  onChange: (next: string[]) => void;
}) {
  const { t } = useLanguage();
  const [showAll, setShowAll] = useState(false);
  const label = (name: string) => t("shv.parishLabel", { name });
  return (
    <fieldset id="shop-parishes" tabIndex={-1} className="space-y-2" {...invalidProps("parishes", errors)}>
      <legend className={SHOP_FORM_LEGEND}>{t("sed.parishes")} <OptionalMark /></legend>
      {parishes.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t("sed.parishesPicked")}>
          {parishes.map((name) => (
            <li key={name} className="inline-flex items-center gap-1 rounded-full border border-border bg-card pl-3 text-ds-13">
              {label(name)}
              <Button type="button" variant="ghost" size="iconCompact" className="text-ds-20 leading-none text-muted-foreground"
                aria-label={t("sed.parishRemove", { name: label(name) })} onClick={() => onChange(parishes.filter((x) => x !== name))}>×</Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ds-13 text-muted-foreground">{t("sed.parishesNoneYet")}</p>
      )}
      <Button type="button" variant="outline" size="sm" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
        {showAll ? t("sed.parishesDone") : t("sed.parishesAdd")}
      </Button>
      <FieldError field="parishes" errors={errors} />
      {showAll && (
      <div className="rounded-xl border border-border p-3 grid grid-cols-1 sm:grid-cols-2 gap-2" data-testid="shop-parish-list">
        {[...PARISHES].sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
          const id = `parish-${p.slug}`;
          const on = parishes.includes(p.name);
          return (
            <div key={p.slug} className="flex items-center gap-2 min-w-0">
              <Checkbox
                id={id}
                checked={on}
                onCheckedChange={(v) => onChange(v === true ? [...parishes, p.name] : parishes.filter((x) => x !== p.name))}
              />
              <Label htmlFor={id} className="block min-h-11 min-w-0 flex-1 truncate py-3 font-normal">{label(p.name)}</Label>
            </div>
          );
        })}
      </div>
      )}
    </fieldset>
  );
}
