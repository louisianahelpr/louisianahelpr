/**
 * Messages with a shop (Shops H1, migration 20261105185006_shops_talk; owner L48 "any time", before and after
 * ordering). One thread per shop and member. The server is the protection: nobody reads or writes the tables
 * directly; shops_talk_view returns only the caller's own thread (each message theirs or not, never a person's id),
 * and shops_send_talk_message runs the contact-leak filter, the block check, the rate limit and the notice.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "./rpcErrorCopy";

function rpcData<T>(result: { data: T; error: { message: string } | null }, words: (e: unknown) => string | null): T {
  if (!result.error) return result.data;
  try {
    unwrap(result);
  } catch (thrown) {
    const e = thrown as Error & { userMessage?: string };
    const msg = words(thrown);
    if (msg && Object.isExtensible(e)) e.userMessage = msg;
    throw e;
  }
  return result.data;
}

interface ShopTalkMessage {
  id: string;
  mine: boolean;
  body: string;
  created_at: string;
  /** SHO-391: an admin removed it after a report; the body then says so. Absent on an older server. */
  removed?: boolean;
  /** SHO-390: the item or custom request it was written about, when it was sent from that card. */
  about?: string | null;
}

/** SHO-390: the order or custom request whose card opened the chat. */
export type ShopTalkAbout = { kind: "order" | "request"; id: string };

/** SHO-390: what the pinned line under the chat's title says (shops_talk_context). */
export interface ShopTalkContext {
  kind: "order" | "request";
  id: string;
  title: string;
  quantity: number | null;
  /** How many other items the order has. */
  more: number;
  ready_date: string | null;
  status: string;
}

export interface ShopTalkView {
  talk_id: string;
  shop_id: string;
  side: "buyer" | "shop";
  /** The shop's name for the member; the member's first name for the shop. */
  other_label: string;
  /** False while the shop is hidden or either side has blocked the other. */
  open: boolean;
  /** S2-026: the chat is closed because of the shop's own state (never set for a block). Absent on an older server. */
  shop_off?: boolean;
  /** SHO-414: older messages are left to ask for ("Show earlier"). Null on a check for new ones; absent on an older server. */
  has_earlier?: boolean | null;
  messages: ShopTalkMessage[];
}

export interface ShopTalkRow {
  talk_id: string;
  side: "buyer" | "shop";
  other_label: string;
  last_at: string;
  last_mine: boolean;
  unread: boolean;
}

export const MY_SHOP_TALKS_KEY = ["shops", "my-talks"] as const;

/**
 * Q1947: the chat for a shop order, from its card, for either side (shops_open_order_talk, 20261105225245): the buyer's
 * thread with the shop, or the shop owner's thread with that buyer. Made on first use.
 */
export async function openShopOrderTalk(orderId: string): Promise<string> {
  return rpcData(await supabase.rpc("shops_open_order_talk", { p_order_id: orderId }),
    (e) => rpcErrorMessage("shops_open_order_talk", e)) as string;
}

/**
 * S2-018 (Shops audit 2, 20261112223654): the chat about a custom request, for either side (shops_open_request_talk):
 * the same one thread per shop and member. Made on first use.
 */
export async function openShopRequestTalk(requestId: string): Promise<string> {
  return rpcData(await supabase.rpc("shops_open_request_talk", { p_request_id: requestId }),
    (e) => rpcErrorMessage("shops_open_request_talk", e)) as string;
}

/** The caller's thread with a shop, made on first use. */
export async function openShopTalk(shopId: string): Promise<string> {
  return rpcData(await supabase.rpc("shops_open_talk", { p_shop_id: shopId }), (e) => rpcErrorMessage("shops_open_talk", e)) as string;
}

/**
 * One part of a chat (SHO-414): the newest 100 messages, the 100 before a message ("Show earlier"), or only what came
 * after a time (the 15 second check). A server without shops_talk_page yet still answers with the whole chat.
 */
export async function fetchShopTalk(talkId: string, part: { before?: string; after?: string } = {}): Promise<ShopTalkView> {
  const page = await supabase.rpc("shops_talk_page", {
    p_talk_id: talkId,
    ...(part.before ? { p_before: part.before } : {}),
    ...(part.after ? { p_after: part.after } : {}),
  });
  if (!isMissingRpcNamed(page.error, "shops_talk_page")) {
    return rpcData(page, (e) => rpcErrorMessage("shops_talk_page", e)) as unknown as ShopTalkView;
  }
  return rpcData(await supabase.rpc("shops_talk_view", { p_talk_id: talkId }),
    (e) => rpcErrorMessage("shops_talk_view", e)) as unknown as ShopTalkView;
}

/** SHO-390: the order or request this chat was opened from; null when it is not between these two. */
export async function fetchShopTalkContext(talkId: string, about: ShopTalkAbout): Promise<ShopTalkContext | null> {
  return rpcData(await supabase.rpc("shops_talk_context", {
    p_talk_id: talkId, ...(about.kind === "order" ? { p_order_id: about.id } : { p_request_id: about.id }),
  }), (e) => rpcErrorMessage("shops_talk_context", e)) as unknown as ShopTalkContext | null;
}

/** Send one message. A message with contact details is refused by the server's filter (its words are shown). */
export async function sendShopTalkMessage(talkId: string, body: string, about?: ShopTalkAbout | null): Promise<string> {
  return rpcData(await supabase.rpc("shops_send_talk_message", {
    p_talk_id: talkId, p_body: body,
    ...(about?.kind === "order" ? { p_about_order_id: about.id } : about?.kind === "request" ? { p_about_request_id: about.id } : {}),
  }),
    (e) => rpcErrorMessage("shops_send_talk_message", e)) as string;
}

/** SHO-400: how many chats one read returns (shops_my_talks). */
export const SHOP_TALKS_PAGE = 50;

/** SHO-400: the last row of the page already shown; the next page starts after it. */
export type ShopTalksCursor = Pick<ShopTalkRow, "last_at" | "talk_id">;

/** One page of the caller's threads, newest first: both sides, or only one with `side`. */
export async function fetchMyShopTalks({ before, side }: { before?: ShopTalksCursor | null; side?: "buyer" | "shop" } = {}): Promise<ShopTalkRow[]> {
  return (rpcData(await supabase.rpc("shops_my_talks", {
    ...(before ? { p_before: before.last_at, p_before_id: before.talk_id } : {}),
    ...(side ? { p_side: side } : {}),
  }), (e) => rpcErrorMessage("shops_my_talks", e)) ?? []) as unknown as ShopTalkRow[];
}

export async function markShopTalkRead(talkId: string): Promise<void> {
  rpcData(await supabase.rpc("shops_mark_talk_read", { p_talk_id: talkId }), (e) => rpcErrorMessage("shops_mark_talk_read", e));
}

/**
 * SHO-386 (Shops audit 12-03, 20261206172128): block the other side of this chat (the shop's owner for a shopper, the
 * shopper for the shop). The server resolves who that is and returns no id.
 */
export async function blockShopTalkOther(talkId: string): Promise<void> {
  rpcData(await supabase.rpc("shops_block_talk_other", { p_talk_id: talkId }), (e) => rpcErrorMessage("shops_block_talk_other", e));
}
