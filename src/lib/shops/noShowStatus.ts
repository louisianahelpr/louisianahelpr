/**
 * SELL-06: an order the shop says the buyer missed still read "Ready for pickup" (and "Ready. Waiting for the buyer" to
 * the shop), while the buyer has 48 hours to answer or loses the money and gets a strike (shops_contest_no_show,
 * shop_settle_no_show; owner 2026-12-22). The card's status pill says so instead. Null when no such report is waiting.
 */
import { wordInLang } from "@/lib/i18n/inLang";
import { handoverUntil } from "./handoverWords";

const NO_SHOW_ANSWER_HOURS = 48;

/**
 * The open no-show report on a paid, accepted order. A reported problem (their answer included) or the shop's own "Handed
 * over" after all takes over from it, as shop_settle_no_show skips both.
 */
export function openNoShowAt(status: string, h: { no_show_at?: string | null; problem_at: string | null; shop_confirmed_at?: string | null } | null | undefined): string | null {
  return status === "accepted" && h && !h.problem_at && !h.shop_confirmed_at ? h.no_show_at ?? null : null;
}

export function noShowStatusWords(noShowAt: string | null, side: "buyer" | "shop"): string | null {
  if (!noShowAt) return null;
  const until = handoverUntil(Date.parse(noShowAt) + NO_SHOW_ANSWER_HOURS * 3_600_000);
  return side === "buyer"
    ? wordInLang("shw.noShowBuyer", `The shop says you missed it. Answer by ${until}`, { until })
    : wordInLang("shw.noShowShop", "No-show reported. Waiting for the buyer's answer");
}
