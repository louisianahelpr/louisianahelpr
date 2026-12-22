/**
 * Message a shop (Shops H1, owner L48: any time, before and after ordering; migration 20261105185006_shops_talk).
 * A member's "Message" on a shop's page opens their one thread with that shop over the page (?talk=<id>, the link the
 * notices carry too). On their own shop's page the owner sees "Messages", one row per member who wrote, unread first
 * in bold. The server is the protection (shops_talk_view / shops_send_talk_message): only the two sides read or write,
 * and the contact-leak filter and the block check run there.
 */
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, ChevronRight, MessageCircle, MoreHorizontal, SendHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ListRow, ListRowLink } from "@/components/ui/ListRow";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { ErrorState } from "@/components/ui/ErrorState";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { chatBubbleShape, chatBubbleStyle } from "@/components/messages/chatView/chatBubbleLook";
import { dateDividerLabel } from "@/components/messages/chatView/chatViewHelpers";
import { shopTalkLeakHint } from "@/lib/shops/talkLeakHint";
import { UNREAD_MARK } from "@/components/messages/ConversationRow";
import { rowAge } from "@/components/messages/rowAge";
import "@/lib/i18n/enMessages";
import { getLang, t as tr, useLanguage } from "@/lib/i18n/language";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { blockShopTalkOther, fetchShopTalk, fetchShopTalkContext, markShopTalkRead, MY_SHOP_TALKS_KEY, openShopOrderTalk, openShopRequestTalk, openShopTalk, sendShopTalkMessage, type ShopTalkAbout, type ShopTalkContext, type ShopTalkView } from "@/lib/shops/talk";
import { joinShopTalk } from "@/lib/shops/talkPages";
import { useMyShopTalks } from "@/lib/shops/useMyShopTalks";
import { customDayText } from "@/lib/shops/customRequests";
import { fetchShopTalkSummary, refreshShopTalksBadge, SHOP_TALKS_SUMMARY_KEY } from "@/lib/shops/talkUnread";
import { focusSheetItself } from "@/components/declutter/focusSheetItself";
import { OlderShopTalks } from "./OlderShopTalks";
import { ShopCard } from "./ShopProfile";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

/** SHO-393: the time under a bubble (the day is on the divider above it), as the Declutter order chat shows it. */
const clock = (iso: string) => new Date(iso).toLocaleTimeString(getLang() === "es" ? "es-US" : [], { hour: "numeric", minute: "2-digit" });
const dayKey = (iso: string) => new Date(iso).toDateString();
/** SHO-393: the count shows only near the 1,000-character limit. */
export const SHOP_TALK_COUNT_FROM = 900;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Q1947: Declutter's "Sell it for me" sheet opens a business's chat with ?ask=quote, and the message box starts with
 * this line for the member to finish and send (nothing is sent for them). SHO-413: in the member's language.
 */
export const quoteDraft = () => tr("msg.shop.quoteDraft");

function useTalkParam() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const talkId = params.get("talk");
  const set = (id: string | null, about?: ShopTalkAbout) => {
    // SHO-410: a sheet this app opened with a push closes by going back over it, so the first Back afterwards
    // leaves the page instead of landing on an identical copy. A sheet opened from a link keeps the replace.
    if (!id && (location.state as { talkPushed?: boolean } | null)?.talkPushed) { navigate(-1); return; }
    const next = new URLSearchParams(params);
    // SHO-390: the card's order or request goes in the link, so the chat says what it is about.
    next.delete("about");
    if (id) next.set("talk", id); else { next.delete("talk"); next.delete("ask"); }
    if (id && about) next.set("about", `${about.kind}:${about.id}`);
    setParams(next, id ? { state: { talkPushed: true } } : { replace: true });
  };
  return [talkId && UUID.test(talkId) ? talkId : null, set] as const;
}

/** SHO-390: "order:<id>" or "request:<id>" from the link; anything else is ignored. */
export function shopTalkAboutParam(raw: string | null): ShopTalkAbout | null {
  const [kind, id] = (raw ?? "").split(":");
  return (kind === "order" || kind === "request") && UUID.test(id ?? "") ? { kind, id } : null;
}

/** SHO-390: "About: Lemon pie × 2 and 1 more · Ready Fri, Dec 5". */
export function shopTalkAboutLine(c: Pick<ShopTalkContext, "kind" | "title" | "quantity" | "more" | "ready_date">): string {
  const what = `${c.title}${(c.quantity ?? 1) > 1 ? ` × ${c.quantity}` : ""}${c.more > 0 ? ` ${tr("msg.shop.aboutMore", { n: c.more })}` : ""}`;
  const about = tr(c.kind === "order" ? "msg.shop.aboutOrder" : "msg.shop.aboutRequest", { item: what });
  if (!c.ready_date) return about;
  return `${about} · ${tr(c.kind === "order" ? "msg.shop.aboutReady" : "msg.shop.aboutWanted", { day: customDayText(c.ready_date) })}`;
}

/**
 * S2-026 (Shops audit 2): a closed chat says why when the shop's own state closed it (shops_talk_view.shop_off:
 * hidden, off Helpr, the owner's standing) and keeps the plain line for a block, which is never named.
 */
export function closedChatText(t: Pick<ShopTalkView, "side" | "shop_off">): string {
  if (!t.shop_off) return tr("msg.shop.closedRead");
  return t.side === "buyer"
    ? tr("msg.shop.closedShopOff")
    : tr("msg.shop.closedMineOff");
}

/** A member's "Message" button on a shop's page: opens (or makes) their thread with the shop. */
export function ShopMessageButton({ shopId }: { shopId: string }) {
  useLanguage();
  const [, setTalk] = useTalkParam();
  const open = useMutation({ mutationFn: () => openShopTalk(shopId), onSuccess: (id) => setTalk(id) });
  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" className="rounded-full" disabled={open.isPending} onClick={() => open.mutate()}>
        <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden />
        {tr("msg.shop.messageBtn")}
      </Button>
      {open.isError && <p role="alert" className="text-ds-13 text-destructive-ink">{shopsErrorMessage(open.error)}</p>}
    </div>
  );
}

/**
 * Q1947: "Message" on a shop order's card, for either side (the buyer writes to the shop, the shop to the buyer). It
 * opens the same one thread per shop and member as the shop page's Message, over the orders screen (?talk=).
 */
export function ShopOrderMessageButton({ orderId, requestId, side }: { orderId?: string; requestId?: string; side: "buyer" | "shop" }) {
  useLanguage();
  const [, setTalk] = useTalkParam();
  // S2-018 (Shops audit 2): a custom request's card opens the same thread (shops_open_request_talk), so either side
  // can ask a question before a price is sent or ordered.
  const open = useMutation({
    mutationFn: () => (requestId ? openShopRequestTalk(requestId) : openShopOrderTalk(orderId ?? "")),
    onSuccess: (id) => setTalk(id, requestId ? { kind: "request", id: requestId } : orderId ? { kind: "order", id: orderId } : undefined),
  });
  return (
    <div className="space-y-1" data-shop-order-message="">
      <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={open.isPending} onClick={() => open.mutate()}>
        <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden />
        {side === "buyer" ? tr("msg.shop.messageShop") : tr("msg.shop.messageBuyer")}
      </Button>
      {open.isError && <p role="alert" className="text-ds-13 text-destructive-ink">{shopsErrorMessage(open.error)}</p>}
    </div>
  );
}

/** The owner's threads on their own shop page. */
export function ShopTalksCard() {
  useLanguage();
  const [, setTalk] = useTalkParam();
  // SHO-400: only the shop's own chats, a page at a time, so chats with other shops never push one out.
  const talks = useMyShopTalks("shop");
  const mine = talks.data ?? [];
  return (
    <ShopCard id="shop-messages" title={tr("msg.shop.cardTitle")}>
      {talks.isError ? (
        <ErrorState variant="inline" title={tr("msg.shop.loadFailed")} body={shopsErrorMessage(talks.error)} onRetry={() => void talks.refetch()} />
      ) : talks.isPending ? (
        <p className="text-ds-13 text-muted-foreground" role="status">{tr("msg.shop.loading")}</p>
      ) : mine.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">{tr("msg.shop.ownerEmpty")}</p>
      ) : (
        <>
        <ul className="divide-y divide-border" data-shop-talks="">
          {mine.map((t) => (
            <li key={t.talk_id}>
              {/* SHO-407: the inbox's unread mark and age ("2h"), not a " · New" word and a clock time. */}
              <ListRow onClick={() => setTalk(t.talk_id)} trailing={<span className="shrink-0 text-ds-12 text-muted-foreground">{rowAge(t.last_at)}</span>}>
                <span className="flex min-w-0 items-center gap-2">
                  {t.unread && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={UNREAD_MARK} role="status" aria-label={tr("msg.shop.unread")} data-shop-talk-unread="" />}
                  <span className={`truncate text-ds-13 ${t.unread ? "font-bold" : ""}`} title={t.other_label}>{t.other_label}</span>
                </span>
              </ListRow>
            </li>
          ))}
        </ul>
        <OlderShopTalks talks={talks} />
        </>
      )}
    </ShopCard>
  );
}

/**
 * SHO-403: the owner's working screen (Shops -> Shop) shows the shop's chats as one row, "Messages · 2 new", that
 * opens Messages -> Shops. Nothing while the shop has no chat yet. SHO-400: counted by the server over every chat.
 */
export function ShopTalksDashRow() {
  useLanguage();
  const counts = useQuery({ queryKey: [...MY_SHOP_TALKS_KEY, "dash"], queryFn: fetchShopTalkSummary, staleTime: 30_000 });
  if (!counts.data?.shop_total) return null;
  const fresh = counts.data.shop_unread;
  return (
    <ListRowLink to="/messages?section=shops" data-shop-talks-dash="">
      <span className="flex min-w-0 items-center gap-2">
        <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className={`min-w-0 break-words text-ds-14 ${fresh > 0 ? "font-bold" : "font-semibold"}`}>
          {fresh > 0 ? tr("msg.shop.dashNew", { n: fresh }) : tr("msg.shop.cardTitle")}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </ListRowLink>
  );
}

/** The thread for ?talk=<id>; closing it takes the parameter off. */
export function ShopTalkFromLink() {
  const [talkId, setTalk] = useTalkParam();
  const [params] = useSearchParams();
  if (!talkId) return null;
  const quote = params.get("ask") === "quote";
  return <ShopTalkSheet talkId={talkId} onClose={() => setTalk(null)} initialDraft={quote ? quoteDraft() : ""} quote={quote} about={shopTalkAboutParam(params.get("about"))} />;
}

/** SHO-406: the sheet's title. "Chat" while loading; "Message this shopper" when the shopper's name is hidden. */
export function shopTalkTitle(t: Pick<ShopTalkView, "side" | "other_label"> | undefined): string {
  if (!t) return tr("msg.shop.loadingTitle");
  if (t.side === "shop" && t.other_label === "A shopper") return tr("msg.shop.thisShopper");
  return tr("msg.shop.titleTo", { name: t.other_label });
}

function ShopTalkSheet({ talkId, onClose, initialDraft = "", quote = false, about = null }: { talkId: string; onClose: () => void; initialDraft?: string; quote?: boolean; about?: ShopTalkAbout | null }) {
  useLanguage();
  const webDesktop = useIsWebDesktop();
  const qc = useQueryClient();
  const key = ["shops", "talk", talkId] as const;
  // The newest message this open sheet has marked read: undefined until the first mark ("" for a chat with none).
  const markedNewest = useRef<string | undefined>(undefined);
  const firstRead = useRef(true);
  // A light poll while the thread is open (the other side's new message shows within 15 seconds).
  const talk = useQuery({ queryKey: key, queryFn: async () => {
    // SHO-414: the first read of an open sheet takes the newest 100; each check after it only what came since. The part
    // is joined to what is held when it arrives, so a "Show earlier" that landed meanwhile is kept.
    const held = firstRead.current ? undefined : qc.getQueryData<ShopTalkView>(key);
    const last = held?.messages[held.messages.length - 1];
    const part = await fetchShopTalk(talkId, last ? { after: last.created_at } : {});
    const view = firstRead.current ? part : joinShopTalk(qc.getQueryData<ShopTalkView>(key), part);
    firstRead.current = false;
    // Seen = read, marked once per newest message (lead 11-05: the 15 s poll wrote every 15 s while a thread sat
    // open). A failed read mark only leaves the thread bold in the owner's list; the next poll tries again.
    const newest = view.messages[view.messages.length - 1]?.id ?? "";
    if (markedNewest.current !== newest) {
      markedNewest.current = newest;
      void markShopTalkRead(talkId).then(
        () => {
          // SHO-388: the badge's shop part drops now wherever the chat was read (Messages tells it on its own).
          const summaryMounted = (qc.getQueryCache().find({ queryKey: SHOP_TALKS_SUMMARY_KEY, exact: true })?.getObserversCount() ?? 0) > 0;
          void refreshShopTalksBadge(summaryMounted).catch(() => { /* a failed re-read keeps what the badge had; its next reason reads again */ });
          return qc.invalidateQueries({ queryKey: MY_SHOP_TALKS_KEY });
        },
        () => { markedNewest.current = undefined; },
      );
    }
    return view;
  }, refetchInterval: 15_000 });
  // SHO-390: the order or request this chat was opened from, pinned under the title. A failed read only leaves it off.
  const context = useQuery({
    queryKey: ["shops", "talk-context", talkId, about?.kind, about?.id], enabled: !!about,
    queryFn: () => fetchShopTalkContext(talkId, about as ShopTalkAbout),
  });
  const [draft, setDraft] = useState(initialDraft);
  const [refusal, setRefusal] = useState<string | null>(null);
  // SHO-413: after the quote line is sent, say once where the answer comes.
  const [quoteSent, setQuoteSent] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const focusedBox = useRef(false);
  // Q1947: the other side's message can be reported (shop_talk_message; the server refuses your own).
  const [reporting, setReporting] = useState<string | null>(null);
  // SHO-386: Block the other side (the shop's owner, or this shopper), from the menu or after a Report.
  const [blocking, setBlocking] = useState(false);
  const block = useMutation({
    mutationFn: () => blockShopTalkOther(talkId),
    onSuccess: () => {
      setBlocking(false);
      toast(tr("msg.shop.blocked"));
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: MY_SHOP_TALKS_KEY });
    },
    onError: (err) => { setBlocking(false); toast.error(shopsErrorMessage(err)); },
  });
  const send = useMutation({
    mutationFn: () => sendShopTalkMessage(talkId, draft.trim(), context.data ? about : null),
    onSuccess: () => { setDraft(""); setRefusal(null); if (quote) setQuoteSent(true); void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: MY_SHOP_TALKS_KEY }); },
    onError: (err) => setRefusal(shopsErrorMessage(err)),
  });
  const t = talk.data;
  const open = !!t?.open;
  const showCount = draft.length >= SHOP_TALK_COUNT_FROM;
  const leak = shopTalkLeakHint(draft);
  const formId = `shop-talk-form-${talkId}`;
  // SHO-413: a quote chat opens with the box focused and the cursor after the started line.
  useEffect(() => {
    const box = boxRef.current;
    if (!quote || focusedBox.current || !open || !box) return;
    focusedBox.current = true;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [quote, open, t]);
  // S2-036 (Shops audit 2): only the messages scroll; the chat opens (and stays) at the newest message.
  const listRef = useRef<HTMLDivElement>(null);
  const newestId = t?.messages[t.messages.length - 1]?.id;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [newestId]);
  // SHO-414: "Show earlier" adds messages above, so what was on screen is kept where it was (the browser would
  // otherwise leave the list at the top, on messages the person has not reached yet).
  const heightBefore = useRef<number | null>(null);
  const oldestId = t?.messages[0]?.id;
  const earlier = useMutation({
    mutationFn: () => fetchShopTalk(talkId, { before: oldestId }),
    onSuccess: (part) => {
      const el = listRef.current;
      heightBefore.current = el ? el.scrollHeight - el.scrollTop : null;
      // The button goes away with the last part: focus stays in the list instead of falling out of the sheet.
      if (!part.has_earlier) el?.focus({ preventScroll: true });
      qc.setQueryData<ShopTalkView>(key, (now) => joinShopTalk(now, part));
    },
  });
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || heightBefore.current === null) return;
    el.scrollTop = el.scrollHeight - heightBefore.current;
    heightBefore.current = null;
  }, [oldestId]);
  // S2-025 (Shops audit 2): a message from the other side that arrives while the chat is open is read out (a polite
  // live region); the ones already there when it opens are not.
  const seenNewest = useRef<string | null | undefined>(undefined);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (!t) return;
    const last = t.messages[t.messages.length - 1];
    if (seenNewest.current === undefined) { seenNewest.current = last?.id ?? null; return; }
    if (!last || last.id === seenNewest.current) return;
    seenNewest.current = last.id;
    if (!last.mine) setAnnounce(tr("msg.shop.newFrom", { name: t.other_label, body: bubbleText(last) }));
  }, [t]);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page flex max-h-[90dvh] flex-col gap-0 overflow-hidden ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-shop-talk="">
        {/* S2-036: the title and the reply box stay put; only the middle (note + messages) scrolls. */}
        <SheetHero title={t ? shopTalkTitle(t) : tr("msg.shop.loadingTitle")} />
        {context.data && (
          <p className="mt-2 shrink-0 break-words rounded-xl border border-border bg-card px-3 py-2 text-ds-13 font-semibold text-foreground" data-shop-talk-about="">
            {shopTalkAboutLine(context.data)}
          </p>
        )}
        {talk.isError ? (
          <ErrorState variant="inline" title={tr("msg.shop.chatFailed")} body={shopsErrorMessage(talk.error)} onRetry={() => void talk.refetch()} />
        ) : talk.isPending || !t ? (
          <p className="mt-2 text-ds-14 text-muted-foreground">{tr("msg.shop.loading")}</p>
        ) : (
          <>
          <div ref={listRef} tabIndex={-1} className="outline-none mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain" data-shop-talk-scroll="">
            <div className="flex items-start gap-1">
              <p className="min-w-0 flex-1 rounded-xl px-3 py-2 text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }}>
                {t.side === "buyer" ? tr("msg.shop.privacyBuyer") : tr("msg.shop.privacyShop")}
              </p>
              {open && <ShopTalkMenu name={blockName(t)} onBlock={() => setBlocking(true)} />}
            </div>
            {!open && (
              <p className="rounded-xl border border-border bg-card px-3 py-2 text-ds-13 text-foreground" data-shop-talk-closed="">
                {closedChatText(t)}
              </p>
            )}
            <p className="sr-only" aria-live="polite" data-shop-talk-live="">{announce}</p>
            {t.has_earlier && (
              <div className="space-y-1 text-center" data-shop-talk-earlier="">
                <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={earlier.isPending} onClick={() => earlier.mutate()}>
                  {earlier.isPending ? tr("msg.shop.loading") : tr("msg.shop.showEarlier")}
                </Button>
                {earlier.isError && <p role="alert" className="text-ds-13 text-destructive-ink">{shopsErrorMessage(earlier.error)}</p>}
              </div>
            )}
            <ol className="space-y-2" aria-label={tr("msg.shop.listLabel")}>
              {t.messages.length === 0 && (
                <li className="text-ds-13 text-muted-foreground" data-shop-talk-empty="">
                  {t.side === "shop" ? tr("msg.shop.emptyShopSide") : tr("msg.shop.emptyBuyerSide")}
                </li>
              )}
              {t.messages.map((m, i) => [
                // SHO-393: day dividers, the job and Declutter chats' bubble look, and who · when (plus Report on the
                // other side's message) on a small line under the bubble, never inside it.
                (i === 0 || dayKey(t.messages[i - 1].created_at) !== dayKey(m.created_at)) && (
                  <li key={`day-${m.id}`} role="separator" aria-label={tr("msg.shop.date", { day: dateDividerLabel(new Date(m.created_at)) })} data-shop-talk-day=""
                    className="pt-2 text-center text-ds-10 font-semibold uppercase tracking-wider text-muted-foreground">
                    {dateDividerLabel(new Date(m.created_at))}
                  </li>
                ),
                <li key={m.id} className={`flex flex-col ${m.mine ? "items-end" : "items-start"}`}>
                  <div className={`max-w-[85%] ${chatBubbleShape(m.mine)}`} style={chatBubbleStyle(m.mine)} data-shop-talk-bubble={m.mine ? "mine" : "theirs"}>
                    {m.about && !m.removed && <p className="mb-0.5 break-words text-ds-11 font-semibold opacity-80" data-shop-talk-message-about="">{tr("msg.shop.aboutItem", { item: m.about })}</p>}
                    <p className={`whitespace-pre-wrap break-words ${m.removed ? "italic" : ""}`}>{bubbleText(m)}</p>
                  </div>
                  <p className="mt-0.5 flex items-center gap-1 px-1 text-ds-11 text-muted-foreground" data-shop-talk-meta="">
                    <span>{m.mine ? tr("msg.shop.you") : t.other_label} · {clock(m.created_at)}</span>
                    {!m.mine && !m.removed && (
                      <>
                        <span aria-hidden>·</span>
                        <InlineTextButton data-report-shop-talk-message=""
                          className="inline-flex min-h-11 items-center px-1 text-ds-11 text-muted-foreground hover:text-foreground"
                          aria-label={tr("msg.shop.reportFrom", { name: t.other_label })} onClick={() => setReporting(m.id)}>
                          {tr("msg.shop.report")}
                        </InlineTextButton>
                      </>
                    )}
                  </p>
                </li>,
              ])}
            </ol>
          </div>
            {open && (
              // SHO-393: one pinned row (a rounded box and an icon Send), the sheet's own X as the only way to close,
              // the count only near the limit, and (SHO-394) a live line when the filter would refuse the message.
              <form id={formId} className="mt-3 shrink-0 space-y-2 border-t border-border pt-3 pb-[max(var(--safe-area-bottom,0px),12px)]" data-shop-talk-composer=""
                onSubmit={(e) => { e.preventDefault(); if (draft.trim()) send.mutate(); }}>
                <label htmlFor={`shop-talk-${talkId}`} className="sr-only">{tr("msg.shop.boxLabel")}</label>
                <div className="flex items-end gap-2">
                  <Textarea ref={boxRef} id={`shop-talk-${talkId}`} rows={1}
                    className="min-h-11 max-h-32 flex-1 resize-none rounded-[22px] border border-input bg-background px-4 py-2.5 text-ds-14"
                    maxLength={1000} value={draft} onChange={(e) => { setDraft(e.target.value); setRefusal(null); }}
                    placeholder={t.side === "buyer" ? tr("msg.shop.writeShop") : tr("msg.shop.writeTo", { name: blockName(t) })}
                    aria-invalid={refusal ? true : undefined}
                    aria-describedby={[showCount ? `shop-talk-count-${talkId}` : "", refusal ? `shop-talk-refusal-${talkId}` : leak ? `shop-talk-leak-${talkId}` : ""].filter(Boolean).join(" ") || undefined} />
                  <Button type="submit" variant="primary" size="icon" className="shrink-0 rounded-full" data-shop-talk-send=""
                    aria-label={send.isPending ? tr("msg.shop.sending") : tr("msg.shop.send")}
                    disabled={send.isPending || draft.trim().length === 0}>
                    <SendHorizontal className="h-5 w-5" aria-hidden />
                  </Button>
                </div>
                {/* S2-025: the 1,000-character limit is shown, not a silent cut (SHO-393: from 900 characters). */}
                {showCount && (
                  <p id={`shop-talk-count-${talkId}`} className="text-right text-ds-12 text-muted-foreground" data-shop-talk-count="">
                    {draft.length}/1000
                  </p>
                )}
                {quoteSent && <p className="text-ds-13 text-muted-foreground" role="status" data-shop-talk-quote-sent="">{tr("msg.shop.quoteSent", { shop: t.other_label })}</p>}
                {refusal && <p id={`shop-talk-refusal-${talkId}`} role="alert" className="text-ds-13 text-destructive-ink">{refusal}</p>}
                {!refusal && leak && <p id={`shop-talk-leak-${talkId}`} className="text-ds-13 text-foreground" data-shop-talk-leak="">{leak}</p>}
              </form>
            )}
          </>
        )}
        {reporting && (
          <Suspense fallback={null}>
            <ReportDialog open onClose={() => setReporting(null)} reportedType="shop_talk_message" reportedId={reporting}
              alsoBlock={t && open ? { name: blockName(t), onBlock: () => setBlocking(true) } : undefined} />
          </Suspense>
        )}
        <BrandConfirmDialog
          open={blocking}
          onOpenChange={(o) => { if (!o && !block.isPending) setBlocking(false); }}
          title={tr("msg.shop.blockTitle", { name: t ? blockName(t) : "" })}
          description={tr("msg.shop.blockBody")}
          primaryLabel={block.isPending ? tr("msg.shop.blocking") : tr("msg.shop.blockYes")}
          primaryTone="sienna"
          primaryDisabled={block.isPending}
          onPrimary={(e) => { e.preventDefault(); block.mutate(); }}
          secondaryLabel={tr("msg.shop.blockCancel")}
        />
      </SheetContent>
    </Sheet>
  );
}

/** SHO-391: a message an admin removed says so, in the reader's language. */
const bubbleText = (m: ShopTalkView["messages"][number]) => (m.removed ? tr("msg.shop.removed") : m.body);

/** SHO-386: who Block names. The shop side never sees a hidden shopper's name, so it reads "this shopper". */
export function blockName(t: Pick<ShopTalkView, "side" | "other_label">): string {
  return t.side === "shop" && t.other_label === "A shopper" ? tr("msg.shop.thisShopperName") : t.other_label;
}

/** SHO-386: the chat's "⋯" menu. Its one item blocks the other side (the red item, as in the job chat's menu). */
function ShopTalkMenu({ name, onBlock }: { name: string; onBlock: () => void }) {
  useLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="iconCompact" className="shrink-0 text-muted-foreground" aria-label={tr("msg.shop.options")} data-shop-talk-menu="">
          <MoreHorizontal className="h-5 w-5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onBlock} data-shop-talk-block="" className="text-[hsl(var(--destructive-ink))] focus:text-[hsl(var(--destructive-ink))]">
          <Ban className="mr-2 h-4 w-4" aria-hidden /> {tr("msg.shop.block", { name })}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
