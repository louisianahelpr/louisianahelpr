import { useLanguage, type Lang } from "@/lib/i18n/language";
import { useGuideLang } from "@/content/giftGuidesLang";

/**
 * Audit 11-30 #55: a guides page root (GiftGuides, GuidesFrame, HolidayHub) re-renders when the reader switches
 * language and when the guides' Spanish words arrive (giftGuidesLang.ts), and asks for them while in Spanish.
 */
export function useGuideWords(): Lang {
  const { lang } = useLanguage();
  useGuideLang(lang);
  return lang;
}
