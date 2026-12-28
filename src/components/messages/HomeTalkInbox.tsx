/**
 * Messages -> Homes: the member's Homes chats (audit 11-05 A-H1, docs/NOT-LAUNCHED.md Q2209; server rentals_my_talks
 * in 20261106182837_homes_talk, a home's own chat since 20261228141836).
 *
 * Each row is one thread, both sides: the other side's first name (fair housing: nothing more; 42 U.S.C. 3604(c)),
 * the listing's headline or the home's name, who wrote last and when, and "New" while the other side's last message is
 * unread. Tapping a row opens the same chat sheet as the listing page, over Messages (?home_talk=<id>; ?talk= is a Shops
 * chat here). The server returns no person's id and no message words for the list, so the row shows none.
 *
 * Mounted by useMessageSections (only while the member has Homes: rentals_my_talks needs the rentals switch): the Homes
 * chip lists every chat, All lists them above the threads, and Unread the unread ones (HOM-22), as Shops' chats.
 * `empty` is what shows when there are none, null above threads. The sheet itself sits on the page (HomeTalkFromLink in
 * useMessageSections), so reading a chat under Unread doesn't close it.
 */
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Home } from "lucide-react";
import { ErrorState } from "@/components/ui/ErrorState";
import { ListRow } from "@/components/ui/ListRow";
import { fetchMyHomeTalks, homeTalkErrorMessage, MY_HOME_TALKS_KEY, type HomeTalkRow } from "@/lib/rentals/talk";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { CONVERSATION_ROW_AVATAR, CONVERSATION_ROW_FRAME } from "./ConversationRow";
import { rowAge } from "./rowAge";

/** What the chat is about and who wrote last: all the row knows (no words). */
function homeTalkRowLine(row: Pick<HomeTalkRow, "side" | "last_mine" | "listing_headline" | "listing_kind">): string {
  const about = row.listing_kind === "home" ? row.listing_headline : t(row.side === "owner" ? "hm.talk.yourListing" : "hm.talk.aHome", { home: row.listing_headline });
  const last = row.last_mine ? "hm.talk.youLast"
    : row.listing_kind === "home" ? (row.side === "member" ? "hm.talk.landlordLast" : "hm.talk.tenantLast")
      : row.side === "member" ? "hm.talk.ownerLast" : "hm.talk.memberLast";
  return `${about} · ${t(last)}`;
}

export function HomeTalkRows({ empty, onlyUnread = false, query = "" }: { empty: ReactNode; onlyUnread?: boolean; query?: string }) {
  const talks = useQuery({ queryKey: MY_HOME_TALKS_KEY, queryFn: fetchMyHomeTalks, staleTime: 30_000 });
  const [params, setParams] = useSearchParams();
  const openTalk = (talkId: string) => {
    const next = new URLSearchParams(params);
    next.set("home_talk", talkId);
    setParams(next);
  };
  if (talks.isError && !talks.data) {
    return (
      <div className={empty ? "px-3 py-3" : undefined}>
        <ErrorState variant="inline" title={t("hm.talk.inboxFailed")} body={homeTalkErrorMessage(talks.error)} onRetry={() => void talks.refetch()} />
      </div>
    );
  }
  if (talks.isPending) return null;
  const q = query.trim().toLowerCase();
  const rows = talks.data.filter((r) => (!onlyUnread || r.unread) && (!q || `${r.other_label} ${r.listing_headline}`.toLowerCase().includes(q)));
  if (rows.length === 0) return <>{empty}</>;
  return (
    // In the empty-threads branch the pane has no padding of its own (ConversationList), so the list brings it.
    <section className={empty ? "px-3 py-3" : undefined} aria-label={t("hm.talk.inbox")} data-home-talk-list="">
      <ul className="space-y-1">
        {rows.map((row) => {
          const line = homeTalkRowLine(row);
          return (
            <li key={row.talk_id}>
              <ListRow className={`${CONVERSATION_ROW_FRAME} justify-start`}
                onClick={() => openTalk(row.talk_id)} data-home-talk-row={row.talk_id}>
                <span className={`${CONVERSATION_ROW_AVATAR} shrink-0 rounded-full inline-flex items-center justify-center bg-muted text-muted-foreground`}
                  aria-hidden="true">
                  <Home className="w-5 h-5" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className={`font-sans truncate min-w-0 grow text-ds-15 ${row.unread ? "font-bold" : "font-semibold"}`} title={row.other_label}>{row.other_label}</span>
                    {row.unread && <span className="text-ds-11 font-semibold px-1.5 py-0.5 rounded-full shrink-0 bg-primary/10 text-foreground" data-home-talk-new="">{t("hm.talk.new")}</span>}
                    <span className="ml-auto shrink-0 text-ds-11 text-muted-foreground whitespace-nowrap">{rowAge(row.last_at)}</span>
                  </span>
                  <span className="block text-ds-12 text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" data-home-talk-line="" title={line}>
                    {line}
                  </span>
                </span>
              </ListRow>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
