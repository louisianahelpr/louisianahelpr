/**
 * SHO-197 (fix queue 12-03): a Shops sentence in the member's language. The English stays where it is written
 * (src/lib/shops); a Spanish reader gets esShopWords.ts by the sentence's own key, or the English when it has none.
 */
import { wordInLang } from "@/lib/i18n/inLang";

/** The dictionary key of one fixed English sentence: its letters and numbers, at most 70 of them. */
export function shopWordKey(english: string): string {
  return `shw.${english.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 70)}`;
}

export function shopWords(english: string): string {
  return wordInLang(shopWordKey(english), english);
}
