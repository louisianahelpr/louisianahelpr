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
  [new RegExp(`^includes ${MONEY} one-time account setup fee$`), "mny.s.includesSetup"],
  [new RegExp(`^${MONEY} one-time account setup fee kept \\(not refundable\\)$`), "mny.s.setupKept"],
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

/** stripe-payouts' "{title} and {n} more" (a sale of several items), in the member's language. */
const andMore = (title: string): string => {
  const m = title.match(/^(.+) and (\d+) more$/);
  return m ? t("mny.x.plMore", { title: m[1], n: m[2] }) : title;
};

const PREFIXED: Readonly<Record<string, readonly [string, MsgKey]>> = {
  tip: ["Tip: ", "mny.x.plTip"],
  cancellation_fee: ["Cancelled job: ", "mny.x.plCancelled"],
  manager_share: ["Your share: ", "mny.x.plShare"],
  crew_block_fee: ["Closed crew spot: ", "mny.x.plCrew"],
};
/** The words stripe-payouts writes when a line has no title of its own. */
const FALLBACK_TITLES = new Set(["A job", "A delivery", "A Declutter sale", "A Shops order"]);
/** Kinds whose label is always one of stripe-payouts' own words (never a member's title). */
const FIXED_KINDS = new Set(["other", "reversal", "referral", "fee_owed", "instant_fee"]);

/**
 * FTU-1369: one payout line's label (stripe-payouts/payoutDetail.ts writes English) in the member's language. Only
 * stripe-payouts' own words change: a job or item title inside a label is the member's text and stays as written.
 */
export function payoutLineWord(kind: string, label: string, lang: Lang): string {
  if (lang !== "es" || !label) return label;
  if (FIXED_KINDS.has(kind)) return moneyWord(label);
  const prefixed = PREFIXED[kind];
  if (prefixed) {
    if (!label.startsWith(prefixed[0])) return label;
    const rest = label.slice(prefixed[0].length);
    // "Tip: a job", "Your share: a Declutter sale": the fallbacks, whole.
    if (/^a (job|delivery|Declutter sale)$/.test(rest)) return moneyWord(label);
    return t(prefixed[1], { title: andMore(rest) });
  }
  // job, delivery, sale, shop_sale: the fallback word ("A job"), else the member's title (a sale may add "and N more").
  if (FALLBACK_TITLES.has(label)) return moneyWord(label);
  return kind === "sale" ? andMore(label) : label;
}
