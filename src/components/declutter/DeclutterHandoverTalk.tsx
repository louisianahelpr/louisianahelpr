/**
 * The handover chat (owner 2026-10-28, Q2462 / issue #3730: when none of the ways the seller ticked works for a
 * buyer, "let them chat to figure it out"; server 20261028235249_declutter_handover_talk).
 *
 *   NoWayWorks      the buyer's checkout, when no way the seller offers is open to them: says so, and
 *                   "Message the seller" opens the chat.
 *   SellerTalks     the seller's Selling tab: each open chat a buyer started, with "Open chat" (SellerTalks.tsx, so
 *                   the tab does not download the chat itself; Q178).
 *   HandoverTalkSheet  the chat itself, opened on /declutter?talk=<id> (the notices link there too). The whole
 *                   history, a message box, and for the seller "Add porch pickup" on the items it is about.
 *
 * Names stay out: the two are "the buyer" and "the seller". Every message goes through
 * declutter_send_handover_message, whose contact-leak filter refuses a phone number, email or payment handle with
 * words the member reads (declutterErrorMessage passes them through).
 */
import { useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { SendHorizontal } from "lucide-react";
import { chatBubbleShape, chatBubbleStyle } from "@/components/messages/chatView/chatBubbleLook";
import { dateDividerLabel } from "@/components/messages/chatView/chatViewHelpers";
import { chatDraftKey, clearSentDraft, useChatDraft } from "@/components/messages/chatView/useChatDraft";
import { useStayAtNewest } from "@/components/messages/chatView/useStayAtNewest";
import { talkSendKey, useSendOnce } from "./useSendOnce";
import { scanMessage } from "@/lib/messageScanner";
import { ErrorState } from "@/components/ui/ErrorState";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useBlockedByMe } from "@/pages/user/useBlockedByMe";
import { useMarkTalkRead } from "./useMarkTalkRead";
import { ReportTalkMessage, TalkBlocked, TalkMenu, useTalkSafety } from "./TalkSafety";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import {
  addHandover,
  fetchHandoverTalk,
  fetchTalkItemPhoto,
  fetchTalkItems,
  openHandoverTalk,
  sendHandoverMessage,
} from "@/lib/declutter/handoverTalk";
import { talkTime } from "@/lib/declutter/talkTime";
import { focusSheetItself } from "./focusSheetItself";
import { Textarea } from "@/components/ui/textarea";
import { FallbackImg } from "./FallbackImg";
import { useOpenTalk } from "./useOpenTalk";
import { getLang, t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";

// AUD31-12: the weekday alone only within 6 days; older lines carry their date.
const when = (iso: string) => talkTime(iso);
// FTU-0821: the lines sit under the order chat's day dividers and carry the clock time only (as DeclutterOrderTalk).
const clock = (iso: string) => new Date(iso).toLocaleTimeString(getLang() === "es" ? "es-US" : [], { hour: "numeric", minute: "2-digit" });
const dayKey = (iso: string) => new Date(iso).toDateString();

/** The buyer's checkout when none of the seller's ways is open to them: no Pay, a way to talk it through. */
export function NoWayWorks({ sellerId, who = "seller" }: { sellerId: string; who?: "seller" | "giver" }) {
  const open = useOpenTalk();
  const start = useMutation({
    mutationFn: () => openHandoverTalk(sellerId),
    onSuccess: (id) => open(id),
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <div className="space-y-2 rounded-[20px] border border-border bg-card p-4" data-no-way-works="">
      <p className="text-ds-14 text-foreground">{tr(who === "giver" ? "cp.ht.noWayGiver" : "cp.ht.noWaySeller")}</p>
      <Button type="button" variant="ghost" size="sm" className="border border-border py-2 text-ds-13 font-semibold tracking-normal disabled:opacity-100"
        disabled={start.isPending} onClick={() => start.mutate()}>
        {start.isPending ? tr("cp.ht.opening") : tr(who === "giver" ? "cp.ht.msgGiver" : "cp.ot.msgSeller")}
      </Button>
    </div>
  );
}

/** The chat for ?talk=<id>; closing it takes the parameter off. */
export function HandoverTalkFromLink() {
  const [params, setParams] = useSearchParams();
  // Deep audit 1122 #3: signed out, no chat sheet (the server refuses it): the guest card asks them to log in.
  const { user } = useCurrentUser();
  const talkId = params.get("talk");
  if (!user || !talkId) return null;
  const close = () => {
    const next = new URLSearchParams(params);
    next.delete("talk");
    setParams(next, { replace: true });
  };
  return <HandoverTalkSheet key={talkId} talkId={talkId} onClose={close} />;
}

function HandoverTalkSheet({ talkId, onClose }: { talkId: string; onClose: () => void }) {
  const webDesktop = useIsWebDesktop();
  const { user } = useCurrentUser();
  const qc = useQueryClient();
  const key = ["declutter", "handover-talk", talkId] as const;
  // A light poll while the chat is open (the other side's new message shows within 15 seconds; never while hidden).
  const talk = useQuery({ queryKey: key, queryFn: () => fetchHandoverTalk(talkId), refetchInterval: 15_000 });
  // B112: seen = read, so the unread reminders stop (on open and on each new message).
  useMarkTalkRead("handover", talkId, talk.data ? talk.data.messages.length : null);
  // MNO-15/17 (messages audit 12-27), as in the order chat: opens at the newest message, keeps what was typed.
  const boxKey = chatDraftKey(user?.id ?? null, `handover-${talkId}`, "talk");
  const [draft, setDraft] = useChatDraft(boxKey);
  // MNO-16: report a message, block who wrote it.
  const otherId = talk.data ? (talk.data.talk.seller_id === user?.id ? talk.data.talk.buyer_id : talk.data.talk.seller_id) : null;
  const safety = useTalkSafety(() => void qc.invalidateQueries({ queryKey: key }), { otherId });
  // F5: this chat's own row does not know about a block, so ask; the box goes at once, and is still gone next time.
  const byMe = useBlockedByMe(user?.id ?? null, otherId ?? undefined);
  const shut = safety.blocked || byMe.data === true;
  const scrollRef = useRef<HTMLDivElement>(null);
  const newest = talk.data?.messages[talk.data.messages.length - 1];
  useStayAtNewest(scrollRef, newest && { id: newest.id, mine: newest.sender_id === user?.id });
  // FTU-0821: said while typing, before Send (the order chat's hint); the server's filter stays the authority.
  const leak = draft.trim() ? scanMessage(draft)[0] ?? null : null;
  const sendKey = talkSendKey("handover", talkId);
  const send = useMutation({
    mutationKey: sendKey,
    mutationFn: ({ words }: { words: string }) => sendHandoverMessage(talkId, words),
    // FTU-1158: a refused send (the server's contact filter, a closed chat) is said under the message box, the same
    // as the order chat, not in a toast that slips away. send.error holds it until the next try.
    onSuccess: (_id, { words }) => { clearSentDraft(boxKey, words); void qc.invalidateQueries({ queryKey: key }); },
  });
  const { sending, sendOnce } = useSendOnce(sendKey, send.mutate);
  const sendError = send.isError ? declutterErrorMessage(send.error) : null;
  const t = talk.data?.talk;
  const iAmSeller = !!t && t.seller_id === user?.id;
  const other = iAmSeller ? "buyer" : "seller";
  const theOther = tr(other === "buyer" ? "cp.ot.theBuyer" : "cp.ot.theSeller");
  const ended = !!t && (t.closed_at !== null || new Date(t.expires_at).getTime() <= Date.now());
  // FTU-0821: say which item this is about, with its photo (the same read AddPorchPickup makes, one request).
  const items = useQuery({
    queryKey: ["declutter", "handover-talk-items", t?.seller_id, t?.buyer_id] as const,
    queryFn: () => fetchTalkItems(t!.seller_id, t!.buyer_id),
    enabled: !!t,
  });
  const firstItem = items.data?.[0] ?? null;
  const photo = useQuery({
    queryKey: ["declutter", "handover-talk-item-photo", firstItem?.item_id] as const,
    queryFn: () => fetchTalkItemPhoto(firstItem!.item_id),
    enabled: !!firstItem,
  });
  const moreItems = (items.data?.length ?? 0) - 1;
  // FTU-1158: once the seller adds porch pickup, the buyer gets a way to checkout from the chat itself.
  const porchOpen = (items.data ?? []).some((i) => Array.isArray(i.handovers) && i.handovers.includes("porch"));
  const formId = `talk-form-${talkId}`;
  const messages = talk.data?.messages ?? [];
  // Block stays in reach in the pinned head; there is nobody to block before they write.
  const lastFromOther = ended || shut ? undefined : messages.filter((m) => m.sender_id !== user?.id).pop()?.id;
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page flex max-h-[90dvh] flex-col overflow-hidden ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-handover-talk="">
        {/* FTU-0821: built like the order chat. The messages scroll; the head (what it is about, Block) and the box
            with Send stay pinned. One way to close: the sheet's own X. */}
        <div className="shrink-0">
        <SheetHero title={tr("cp.ht.title")} />
        {(firstItem || lastFromOther) && (
          <div className="mt-1 flex items-center gap-3" data-handover-talk-head="">
            {photo.data && <FallbackImg src={photo.data} alt="" className="h-11 w-11 shrink-0 rounded-xl bg-photo-empty object-cover" data-handover-talk-photo="" />}
            {firstItem && <p className="min-w-0 break-words text-ds-14 text-muted-foreground" data-handover-talk-item="">
              {moreItems > 0
                ? tr("cp.ht.aboutMore", { title: firstItem.title, n: moreItems })
                : tr("cp.ot.about", { title: firstItem.title })}
            </p>}
            <span className="ml-auto"><TalkMenu lastFromOther={lastFromOther} onBlock={safety.block} /></span>
          </div>
        )}
        </div>
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto" data-handover-talk-scroll="">
        {talk.isError ? (
          <ErrorState variant="inline" title={tr("cp.ot.loadFailed")} body={declutterErrorMessage(talk.error)} onRetry={() => void talk.refetch()} />
        ) : talk.isPending ? (
          <p className="mt-2 text-ds-14 text-muted-foreground">{tr("cp.ot.loading")}</p>
        ) : !t ? (
          <p className="mt-2 text-ds-14 text-muted-foreground">{tr("cp.ht.notAvailable")}</p>
        ) : (
          <div className="mt-2 space-y-3">
            <p className="min-w-0 flex-1 rounded-xl px-3 py-2 text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }}>
              {tr(other === "buyer" ? "cp.ht.ruleBuyer" : "cp.ht.ruleSeller")}
              {ended ? ` ${tr("cp.ot.ended")}` : shut ? "" : tr("cp.ot.openUntil", { when: when(t.expires_at) })}
            </p>
            <ol className="space-y-2" aria-label={tr("cp.ot.messages")}>
              {messages.length === 0 && <li className="text-ds-13 text-muted-foreground">{tr("cp.ht.empty")}</li>}
              {messages.map((m, i) => {
                const mine = m.sender_id === user?.id;
                return [
                  (i === 0 || dayKey(messages[i - 1].created_at) !== dayKey(m.created_at)) && (
                    <li key={`day-${m.id}`} aria-label={tr("cp.ot.date", { day: dateDividerLabel(new Date(m.created_at)) })} data-handover-talk-day=""
                      className="pt-2 text-center text-ds-10 font-semibold uppercase tracking-wider text-muted-foreground">
                      {dateDividerLabel(new Date(m.created_at))}
                    </li>
                  ),
                  <li key={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                    <div className={`max-w-[85%] ${chatBubbleShape(mine)}`} style={chatBubbleStyle(mine)} data-handover-talk-bubble={mine ? "mine" : "theirs"}>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    </div>
                    <p className="mt-1 px-1 text-ds-11 text-muted-foreground" data-handover-talk-meta="">{mine ? tr("cp.ot.you") : theOther} · {clock(m.created_at)}{!mine && <ReportTalkMessage onReport={() => safety.report(m.id)} />}</p>
                  </li>,
                ];
              })}
            </ol>
            {iAmSeller && !ended && !shut && <AddPorchPickup sellerId={t.seller_id} buyerId={t.buyer_id} />}
            {!iAmSeller && porchOpen && !shut && (
              <Button asChild variant="primary" size="sm" data-handover-talk-checkout="">
                <Link to="/declutter?tab=buying">{tr("cp.ht.goCheckout")}</Link>
              </Button>
            )}
          </div>
        )}
        </div>
        {t && !ended && shut && <TalkBlocked />}
        {t && !ended && !shut && !talk.isError && (
          <form id={formId} className="shrink-0 space-y-2 border-t border-border pt-3 pb-[max(var(--safe-area-bottom,0px),12px)]" data-handover-talk-composer=""
            onSubmit={(e) => { e.preventDefault(); if (draft.trim()) sendOnce({ words: draft.trim() }); }}>
            <label htmlFor={`talk-${talkId}`} className="sr-only">{tr("cp.ot.message")}</label>
            <div className="flex items-end gap-2">
              <Textarea id={`talk-${talkId}`} rows={1} className="min-h-11 max-h-32 flex-1 resize-none rounded-[22px] border border-input bg-background px-4 py-2.5 text-ds-14"
                maxLength={1000} value={draft} onChange={(e) => setDraft(e.target.value)}
                placeholder={tr(other === "buyer" ? "cp.ot.writeBuyer" : "cp.ot.writeSeller")}
                aria-describedby={[leak ? `talk-leak-${talkId}` : "", sendError ? `talk-send-error-${talkId}` : ""].filter(Boolean).join(" ") || undefined} />
              <Button type="submit" variant="primary" size="iconCompact" className="shrink-0 rounded-full" aria-label={sending ? tr("cp.ot.sending") : tr("cp.ot.send")}
                disabled={sending || draft.trim().length === 0}>
                <SendHorizontal className="h-5 w-5" aria-hidden />
              </Button>
            </div>
            {leak && <p id={`talk-leak-${talkId}`} className="text-ds-13 text-foreground" data-handover-talk-leak="">{tr("cp.ht.leak", { match: leak.match })}</p>}
            {sendError && <p id={`talk-send-error-${talkId}`} role="alert" className="text-ds-13 text-destructive-ink" data-handover-talk-send-error="">{sendError}</p>}
          </form>
        )}
        {safety.dialogs}
      </SheetContent>
    </Sheet>
  );
}

/** The seller's one way out of a talk: porch pickup on the items it is about (it can't be taken off again). */
function AddPorchPickup({ sellerId, buyerId }: { sellerId: string; buyerId: string }) {
  const qc = useQueryClient();
  const key = ["declutter", "handover-talk-items", sellerId, buyerId] as const;
  const items = useQuery({ queryKey: key, queryFn: () => fetchTalkItems(sellerId, buyerId) });
  const add = useMutation({
    mutationFn: (itemId: string) => addHandover(itemId, "porch"),
    onSuccess: () => { toast(tr("cp.ht.porchAdded")); void qc.invalidateQueries({ queryKey: ["declutter"] }); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (items.isError) {
    return <ErrorState variant="inline" title={tr("cp.ht.itemsFailed")} body={declutterErrorMessage(items.error)} onRetry={() => void items.refetch()} />;
  }
  const noPorch = (items.data ?? []).filter((i) => Array.isArray(i.handovers) && !i.handovers.includes("porch"));
  if (noPorch.length === 0) return null;
  return (
    <div className="space-y-2 rounded-[20px] border border-border bg-card p-3" data-add-porch="">
      <p className="text-ds-13 text-foreground">{tr("cp.ht.porchAsk")}</p>
      <ul className="space-y-2">
        {noPorch.map((i) => (
          <li key={i.item_id}>
            <Button type="button" variant="outline" size="wrapSm" className="w-full max-w-full justify-start text-left font-semibold"
              disabled={add.isPending} onClick={() => add.mutate(i.item_id)}>
              {tr("cp.ht.porchAdd", { title: i.title })}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
