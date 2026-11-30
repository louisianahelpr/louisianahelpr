/**
 * Audit 11-30 High #8: the Money pages' English words (row labels, statuses, the " · " notes the money helpers build)
 * shown in the member's language. The helpers keep writing English (posterSpend, refundedCents, purchaseSpend and the
 * pages' own tables are read by many money tests); the screen looks each word up here by the English it already
 * draws, like Settings' useSettingsWord. A word not listed stays as written (a title, an amount).
 * The amount inside a note is never re-computed: it is lifted from the English as written.
 */
import { t, type Lang } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { formatShortDate } from "@/lib/format";

const KEY_BY_ENGLISH: ReadonlyMap<string, MsgKey> = new Map(
  (Object.entries(enMoneyPages) as [MsgKey, string][]).filter(([, v]) => !v.includes("{")).map(([k, v]) => [v, k]),
);

/** One whole word or line: "Service fee", "Sent", "Card processing cost isn't refunded.". */
export function moneyWord(english: string): string {
  const key = KEY_BY_ENGLISH.get(english);
  return key ? t(key) : english;
}

const MONEY = "(\\$[\\d,]+(?:\\.\\d{2})?)";
const NOTE_SHAPES: readonly [RegExp, MsgKey][] = [
  [new RegExp(`^${MONEY} refunded$`), "mny.rc.amountRefunded"],
  [new RegExp(`^includes ${MONEY} tip$`), "mny.s.includesTip"],
  [new RegExp(`^includes ${MONEY} one-time setup fee$`), "mny.s.includesSetup"],
  [new RegExp(`^${MONEY} one-time setup fee kept \\(not refundable\\)$`), "mny.s.setupKept"],
];

/** A " · "-joined note (" · Cancelled · $23.97 refunded"): each part in the member's language, amounts unchanged. */
export function moneyNote(note: string, lang: Lang): string {
  if (lang !== "es" || !note) return note;
  return note
    .split(" · ")
    .map((part) => {
      for (const [re, key] of NOTE_SHAPES) {
        const m = part.match(re);
        if (m) return t(key, { amount: m[1] });
      }
      return moneyWord(part);
    })
    .join(" · ");
}

/** formatShortDate's "Nov 29" (the year added outside this year), in the member's language ("29 nov"). */
export function moneyShortDate(d: Date, lang: Lang): string {
  if (lang !== "es") return formatShortDate(d);
  if (isNaN(d.getTime())) return "";
  const opts: Intl.DateTimeFormatOptions =
    d.getFullYear() === new Date().getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" };
  return d.toLocaleDateString("es-US", opts);
}
