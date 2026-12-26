import { useLanguage } from "@/lib/i18n/language";

/**
 * The keyboard skip link, in the reader's language (audit 11-30 High #1: "Skip to content" stayed English). UI-20 (audit
 * 12-25): one layer above every top bar (z-50 and later on the page), which drew the logo over it.
 */
export function SkipToContent() {
  const { t } = useLanguage();
  return (
    <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md" data-skip-link="">
      {t("core.skipToContent")}
    </a>
  );
}
