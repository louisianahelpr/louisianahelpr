import type { OrderTalkListRow } from "./orderTalk";

/** The order chats the caller has not read yet (audit 1122 #138). A row from before 20261124192812 has no `unread`
 *  field and reads as read. Its own module, so the many tests that mock orderTalk.ts need not know about it. */
export function unreadOrderTalks<T extends Pick<OrderTalkListRow, "unread">>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.unread === true);
}

/**
 * Vinted vs Declutter 12-11 #11: the order chats whose next step is the caller's, for Messages' "To do" chip. An
 * open chat where the other side wrote last (a reply is owed), or a paid order the caller sold (they hand it over).
 * A closed chat (ended, refunded) never needs anything.
 */
export function orderTalksToDo<T extends Pick<OrderTalkListRow, "open" | "last_mine" | "side" | "stage">>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.open && (!r.last_mine || (r.side === "seller" && r.stage === "paid")));
}

/** DEC-464: the Messages badge (useOrderTalksInBadge) listens for this window event. Messages sends it with
 *  detail { unread } when its own order chat read answers; reading a chat sends it bare, and the badge reads again. */
export const ORDER_TALKS_UNREAD_EVENT = "lh-order-talks-unread";
