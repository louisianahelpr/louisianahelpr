/**
 * SHO-414: an open shop chat is read in parts (shops_talk_page, 20261221209005): the newest 100 messages first, "Show
 * earlier" for the 100 before those, and every 15 seconds only what came after the newest one held. The parts are
 * joined here by message id, so an overlap never shows a message twice.
 */
import type { ShopTalkView } from "./talk";

/** The held chat with one more part joined on. Everything but the messages is the newer answer's. */
export function joinShopTalk(held: ShopTalkView | undefined, part: ShopTalkView): ShopTalkView {
  if (!held) return part;
  const fresh = new Map(part.messages.map((m) => [m.id, m]));
  const messages = held.messages.map((m) => {
    const newer = fresh.get(m.id);
    fresh.delete(m.id);
    return newer ?? m;
  });
  if (fresh.size > 0) {
    messages.push(...fresh.values());
    messages.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)
      // The server's times go past the millisecond; the text settles what the number cannot.
      || (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  }
  return { ...held, ...part, messages, has_earlier: part.has_earlier ?? held.has_earlier };
}
