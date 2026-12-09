/** V-468 (fix queue 12-03 Q3-26): "(optional)" after an optional field's label on Edit my shop; required ones stay unmarked. */
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";

export function OptionalMark() {
  const { t } = useLanguage();
  return <span className="text-ds-11 font-normal text-muted-foreground" data-optional-mark="">{t("sed.optional")}</span>;
}
