/**
 * Fix queue 1203 Q4-113: the words and rules on a poster's Wanted card, kept out of DeclutterWantedViews.tsx
 * (componentSizeRatchet).
 *   DEC-416  an accepted reply whose cart line was missed, cancelled by the seller or removed is not "Accepted": it says
 *            what happened, the card's next step says the deal fell through, and the item is a match again.
 *   DEC-423  each photo says whether sellers can see it yet ("Checking" or "Hidden for a quick look").
 */
import { getLang, t } from "@/lib/i18n/language";
import { timeLeft } from "@/lib/declutter/timeLeft";
import type { NextStepValue } from "@/components/ui/NextStep";
import type { WantedMatch, WantedPost, WantedReply } from "@/lib/declutter/wanted";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclPanels";
// enFreeAsk rides only with FreeAskSheet (one importer, i18nDictionariesRideWithTheirScreens); its two day words here
// come through wordInLang.
import { wordInLang } from "@/lib/i18n/inLang";

const ZONE = "America/Chicago";

/**
 * FTU-0728 / FTU-1317: a reply's answer-by and an accepted reply's pay-by, in Central time (the server's clock) the way
 * Free words its times: "Today 3 PM", "Tomorrow 3 PM", else "Mon 2 PM" (no ":00"), in the reader's language.
 */
export function byWords(iso: string, nowMs = Date.now()): string {
  const locale = getLang() === "es" ? "es-US" : "en-US";
  const d = new Date(iso);
  const day = (x: Date) => new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric" }).format(x);
  const time = new Intl.DateTimeFormat(locale, { timeZone: ZONE, hour: "numeric", minute: "2-digit" }).format(d).replace(":00", "");
  if (day(d) === day(new Date(nowMs))) return wordInLang("fask.todayAt", `Today ${time}`, { time });
  if (day(d) === day(new Date(nowMs + 86_400_000))) return wordInLang("fask.tomorrowAt", `Tomorrow ${time}`, { time });
  return `${new Intl.DateTimeFormat(locale, { timeZone: ZONE, weekday: "short" }).format(d)} ${time}`;
}

/** The cart line states that end an accepted reply without a sale (declutter_my_wanted 'deal'). */
const FELL_THROUGH = new Set(["missed", "cancelled_by_seller", "removed"]);

/** An accepted reply whose deal ended unpaid (absent 'deal', a server before 20261211200000, is not one). */
export const dealFellThrough = (r: WantedReply): boolean => r.status === "accepted" && !!r.deal && FELL_THROUGH.has(r.deal);

/** What a fallen-through reply says instead of "Accepted"; null when the deal did not fall through. */
export function dealWords(r: WantedReply): string | null {
  if (!dealFellThrough(r)) return null;
  return r.deal === "missed" ? t("dsl.wv.dealMissed") : r.deal === "cancelled_by_seller" ? t("dsl.wv.dealCancelled") : t("dsl.wv.dealRemoved");
}

/** Listings that answered the post and still hold it: an open reply, or an accepted one that did not fall through. */
export function answeredItemIds(replies: readonly WantedReply[]): Set<string> {
  return new Set(replies.filter((r) => !dealFellThrough(r)).map((r) => r.item_id));
}

/** The for-sale matches, less the listings already answered (a deal that fell through is a match again). */
export const unansweredMatches = (post: WantedPost): WantedMatch[] => {
  const answered = answeredItemIds(post.replies);
  return post.matches.filter((m) => !answered.has(m.id));
};

/** DEC-423: "Checking" or "Hidden for a quick look" under a photo sellers cannot see yet; null once it shows. */
export function photoStateWords(post: WantedPost, path: string): string | null {
  if (!post.photos_held || !post.photos_cleared) return null; // a server before 20261211200000
  if (post.photos_held.includes(path)) return t("dsl.wv.photoHidden");
  return post.photos_cleared.includes(path) ? null : t("dsl.wv.photoChecking");
}

/** "28 days left" while more than two days remain; then the hours ("19 hours left"). A Wanted post lasts 30 days. */
export function postTimeLeft(expiresAt: string, now = Date.now()): string | null {
  const ms = Date.parse(expiresAt) - now;
  if (Number.isNaN(ms) || ms <= 0) return null;
  return ms > 2 * 86_400_000 ? t("dp.daysLeft", { n: Math.floor(ms / 86_400_000) }) : timeLeft(expiresAt, now);
}

/**
 * The next-step line on your Wanted post (owner 2026-11-01: "people aren't told what to do next"): your move when a
 * seller's reply waits on you (answered in Buying), when you accepted one (close the post) or when it ran out (post it
 * again); otherwise who it waits on (sellers near you) and how long it stays up.
 */
export function wantedNextStep(post: WantedPost, gotIt: boolean, payBy: string | null = null): NextStepValue {
  if (post.status === "closed") return { who: "info", text: t("dsl.wv.closed") };
  if (post.status === "expired") return { who: "you", text: t("dsl.wv.postAgainStep") };
  const yours = post.replies.filter((r) => r.status === "open" && r.awaiting === "buyer").length;
  if (yours > 0) return { who: "you", text: yours === 1 ? t("dsl.wv.answerOne") : t("dsl.wv.answerMany", { n: yours }) };
  // A3-77: an accepted answer still in the cart is "check out by <time>", never "close this post".
  if (payBy) return { who: "you", text: t("dsl.wv.checkOutBy", { time: byWords(payBy) }) };
  if (gotIt) return { who: "you", text: t("dsl.wv.closeIfGot") };
  // DEC-416: an accepted answer that was never paid is not "waiting on sellers".
  // Only say "back up" when that item is still a match; a withdrawn or held one is not for sale.
  const fell = post.replies.filter(dealFellThrough);
  if (fell.length > 0) {
    const back = fell.some((r) => post.matches.some((m) => m.id === r.item_id));
    return { who: "you", text: t(back ? "dsl.wv.dealFellThrough" : "dsl.wv.dealFellThroughGone") };
  }
  // F349 (audit 11-10): the days left sit on the card's own line, so this line says only who it waits on.
  return { who: "them", text: t("dsl.wv.waitingSellers") };
}
