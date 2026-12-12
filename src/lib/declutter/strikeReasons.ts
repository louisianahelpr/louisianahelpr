/**
 * Deep audit 11-22 #40: the strikes line said "You have 1 of 3 strikes." with no reason. Each reason a strike can carry
 * (public.declutter_strikes.reason, the newest declutter_strikes_reason_check), worded in enDeclSell / esDeclSell as
 * `dsl.strike.r.<reason>`. Guard: src/test/declutterStrikeWhy.test.tsx (every reason the constraint allows has words).
 */
import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclSellTabs";

export const STRIKE_REASONS = [
  "missed_checkout", "not_picked_up", "seller_no_show", "item_gone_after_sale", "cancelled_after_offers", "not_as_described",
  "fake_offer", "false_report",
  // DEC-237 (20261211000500): an admin decision that isn't a no-show or an item not as described.
  "problem_decided",
] as const;

type StrikeReason = (typeof STRIKE_REASONS)[number];
const isStrikeReason = (reason: string): reason is StrikeReason => (STRIKE_REASONS as readonly string[]).includes(reason);

export const strikeReasonWords = (reason: string) => {
  const key: MsgKey = isStrikeReason(reason) ? `dsl.strike.r.${reason}` : "dsl.strike.r.other";
  return t(key);
};
