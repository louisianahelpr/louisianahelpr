import { CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";
import { wordInLang } from "@/lib/i18n/inLang";

/** FTUD-139: a category key in the reader's words ("kitchen" -> "Kitchen"), or null for an unknown key. */
export function goneCategoryWords(category: string | null | undefined): string | null {
  if (!category || !CATEGORY_LABEL[category]) return null;
  return wordInLang(`decl.cat.${category}`, CATEGORY_LABEL[category]);
}
