/**
 * Vinted vs Declutter part 2, item 1 (owner 12-12 "Build all 17"): our five condition names ("Like new", "Lightly
 * used"...) never said what each one means. One short line per condition, under the condition chips in the Filters
 * sheet, the sell form and Edit listing, from one list so the three never drift apart.
 * Guard: src/test/vd2Items1to5.test.tsx.
 */
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclVd2";

export const CONDITION_STARS = [5, 4, 3, 2, 1] as const;

export function ConditionMeanings() {
  const { t } = useLanguage();
  return (
    <dl className="space-y-1 text-ds-13 leading-snug" aria-label={t("vd2.condWhatTitle")} data-condition-meanings="">
      {CONDITION_STARS.map((n) => (
        <div key={n} data-condition-meaning={n}>
          <dt className="inline font-semibold text-foreground">{t(`decl.cond.${n}` as MsgKey)}:</dt>{" "}
          <dd className="inline text-muted-foreground">{t(`vd2.condWhat.${n}` as MsgKey)}</dd>
        </div>
      ))}
    </dl>
  );
}
