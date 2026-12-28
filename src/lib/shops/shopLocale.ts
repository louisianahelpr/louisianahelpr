/** SSH-11: the locale for every date on a Shops card: the app's language, never the phone's. */
import { getLang } from "@/lib/i18n/currentLang";
import { formatShortDate } from "@/lib/format";

export const shopLocale = (): "es-US" | "en-US" => (getLang() === "es" ? "es-US" : "en-US");

/** The day a Shops strike ends; its year shows when it isn't this one, in Spanish too. */
export const strikeEndDay = (iso: string): string => formatShortDate(iso, shopLocale());
