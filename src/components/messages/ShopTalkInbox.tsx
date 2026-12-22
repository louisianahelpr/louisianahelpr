/**
 * Messages -> Shops: the member's shop chats (Q1947, the rest of Shops H1; server shops_my_talks in
 * 20261105185006_shops_talk). Before: a shop chat could only be reached from the shop's page, the owner's "Messages"
 * card or a notice, and the Shops chip said "Questions and order chats with local shops will show up here" while
 * showing none of them.
 *
 * Each row is one thread, both sides: as a shopper, the shop's name; as a shop's owner, the shopper's first name and
 * "Your shop". Who wrote last and when, and "New" while the other side's last message is unread. Tapping a row opens
 * the same chat sheet as the shop page (?talk=<id>), over Messages. The server returns no person's id and no message
 * words for the list, so the row shows none.
 *
 * Mounted by SectionInboxEmpty / ConversationList as the Shops chip's `Lead` (useMessageSections), only while the
 * member has Shops (shops_my_talks refuses without the switch): `empty` is the chip's empty state when it has no
 * threads, null above threads.
 */
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getNotificationServerSnapshot, getNotificationSnapshot, subscribeNotifications } from "@/components/notificationPanel/notificationStore";
import { useSearchParams } from "react-router-dom";
import { Store } from "lucide-react";
import { ErrorState } from "@/components/ui/ErrorState";
import { ListRow } from "@/components/ui/ListRow";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { MY_SHOP_TALKS_KEY, type ShopTalkRow } from "@/lib/shops/talk";
import { useMyShopTalks } from "@/lib/shops/useMyShopTalks";
import { OlderShopTalks } from "@/components/shops/OlderShopTalks";
import { Skeleton } from "@/components/ui/skeleton";
import { CONVERSATION_ROW_AVATAR, CONVERSATION_ROW_FRAME, UNREAD_MARK } from "./ConversationRow";
import { rowAge } from "./rowAge";
import "@/lib/i18n/enMessages";
import { t } from "@/lib/i18n/language";

/**
 * SHO-408: all the row knows (no words). A shopper reads "You wrote last" / "The shop wrote last" (the title is
 * already the shop's name); the shop's owner reads "Your shop · You answered" / "Your shop · Waiting on your answer".
 */
export function shopTalkRowLine(row: Pick<ShopTalkRow, "side" | "last_mine">): string {
  if (row.side === "buyer") return row.last_mine ? t("msg.ot.youLast") : t("msg.shop.shopLast");
  return `${t("msg.shop.yourShop")} · ${row.last_mine ? t("msg.shop.youAnswered") : t("msg.shop.waitingOnYou")}`;
}

/**
 * SHO-396: a new shop chat, or a new message in one, writes a bell notice, so while this list is open it reads again
 * when the bell's count goes UP (the same signal the Messages badge follows), as job threads update live. The whole
 * MY_SHOP_TALKS_KEY family is refreshed, so Messages' chips and counts follow too. A count going down (a read) never
 * reads again here: reading a chat already refreshes the list.
 */
function useShopTalksFollowBell() {
  const qc = useQueryClient();
  const bell = useSyncExternalStore(subscribeNotifications, getNotificationSnapshot, getNotificationServerSnapshot);
  const total = bell.unreadTotal;
  const last = useRef<number | null>(total);
  useEffect(() => {
    const prev = last.current;
    last.current = total;
    if (prev !== null && total !== null && total > prev) void qc.invalidateQueries({ queryKey: MY_SHOP_TALKS_KEY });
  }, [total, qc]);
}

export function ShopTalkRows({ empty, onlyUnread = false, query = "" }: { empty: ReactNode; onlyUnread?: boolean; query?: string }) {
  const talks = useMyShopTalks();
  useShopTalksFollowBell();
  const [params, setParams] = useSearchParams();
  const openTalk = (talkId: string) => {
    const next = new URLSearchParams(params);
    next.set("talk", talkId);
    // SHO-410: closing the sheet goes back over this push instead of adding a second copy of the page.
    setParams(next, { state: { talkPushed: true } });
  };
  if (talks.isError && !talks.data) {
    return (
      <div className={empty ? "px-3 py-3" : undefined}>
        <ErrorState variant="inline" title={t("msg.shop.inboxFailed")} body={shopsErrorMessage(talks.error)} onRetry={() => void talks.refetch()} />
      </div>
    );
  }
  // SHO-409: two row-shaped placeholders while the list loads, so the pane is never blank and nothing jumps.
  if (talks.isPending) {
    return (
      <div className={empty ? "px-3 py-3" : undefined} role="status" aria-label={t("msg.shop.inboxLoading")} data-shop-talk-loading="">
        {[0, 1].map((i) => (
          <div key={i} className={CONVERSATION_ROW_FRAME} aria-hidden="true">
            <Skeleton className={`${CONVERSATION_ROW_AVATAR} shrink-0 rounded-full`} />
            <span className="flex-1 min-w-0 space-y-2">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="h-3 w-3/5" />
            </span>
          </div>
        ))}
      </div>
    );
  }
  // S2-016: Messages -> Unread lists only the chats with an unread message. SHO-385: the chat open over the list
  // (?talk=) keeps its row after it is read, so the list does not jump under the sheet.
  const openId = params.get("talk");
  const unreadRows = onlyUnread ? talks.data.filter((r) => r.unread || r.talk_id === openId) : talks.data;
  // SHO-395: Messages' search finds a shop chat by its name (the shop's, or the shopper's first name).
  const q = query.trim().toLocaleLowerCase();
  const rows = q ? unreadRows.filter((r) => r.other_label.toLocaleLowerCase().includes(q)) : unreadRows;
  // SHO-400: Unread and search look through the chats already loaded, so the older ones stay one tap away.
  if (rows.length === 0) return <>{empty}{talks.hasNextPage && <div className="px-3 pb-3"><OlderShopTalks talks={talks} /></div>}</>;
  return (
    // In the empty-threads branch the pane has no padding of its own (ConversationList), so the list brings it.
    <section className={empty ? "px-3 py-3" : undefined} aria-label={t("msg.shop.inboxLabel")} data-shop-talk-list="">
      <ul className="space-y-1">
        {rows.map((row) => {
          const line = shopTalkRowLine(row);
          return (
            <li key={row.talk_id}>
              <ListRow className={`${CONVERSATION_ROW_FRAME} justify-start`}
                onClick={() => openTalk(row.talk_id)} data-shop-talk-row={row.talk_id}>
                <span className={`${CONVERSATION_ROW_AVATAR} shrink-0 rounded-full inline-flex items-center justify-center bg-muted text-muted-foreground`}
                  aria-hidden="true">
                  <Store className="w-5 h-5" />
                </span>
                {/* SHO-407: the same unread mark as job and Declutter rows, on the avatar's corner. */}
                {row.unread && <span className="relative -ml-3 -mt-9 h-2.5 w-2.5 shrink-0 self-start rounded-full" style={UNREAD_MARK} role="status" aria-label={t("msg.shop.unread")} data-shop-talk-unread="" />}
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className={`font-sans truncate min-w-0 grow text-ds-15 ${row.unread ? "font-bold" : "font-semibold"}`} title={row.other_label}>{row.other_label}</span>
                    <span className="ml-auto shrink-0 text-ds-11 text-muted-foreground whitespace-nowrap">{rowAge(row.last_at)}</span>
                  </span>
                  <span className="block text-ds-12 text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" data-shop-talk-line="" title={line}>
                    {line}
                  </span>
                </span>
              </ListRow>
            </li>
          );
        })}
      </ul>
      <OlderShopTalks talks={talks} />
      {/* The chat sheet for a tapped row (?talk=) is mounted on the Messages page (useMessageSections.talkSheet). */}
    </section>
  );
}
