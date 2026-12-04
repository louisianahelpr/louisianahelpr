/**
 * DEC-464 review: fired on window (no detail) once this member's side of an order chat is marked read (markTalkRead),
 * so the Messages badge (useOrderTalksInBadge) reads its unread order chat count again. Its own file so the Declutter
 * chat and the navs share the name without either loading the other.
 */
export const ORDER_TALK_READ_EVENT = "lh-order-talk-read";
