import { wordInLang } from "@/lib/i18n/inLang";

/** FTU-0176: the browser tab names the section in the reader's language (the nav's own words, nav.*). */
const TITLE_NOUN_KEYS: Record<string, string> = {
  Home: "nav.home",
  Jobs: "nav.jobs",
  Messages: "nav.messages",
  Declutter: "nav.declutter",
  Shops: "nav.shops",
  Homes: "nav.homes",
};

/** SectionScreen's tab-title noun: its title (Home when it has none), worded in the reader's language. */
export function pageTitleNoun(title: string | undefined): string {
  const noun = title ?? "Home";
  const key = TITLE_NOUN_KEYS[noun];
  return key ? wordInLang(key, noun) : noun;
}
