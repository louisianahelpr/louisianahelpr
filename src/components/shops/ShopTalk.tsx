/**
 * Message a shop (Shops H1, owner L48: any time, before and after ordering; migration 20261105185006_shops_talk).
 * A member's "Message" on a shop's page opens their one thread with that shop over the page (?talk=<id>, the link the
 * notices carry too). On their own shop's page the owner sees "Messages", one row per member who wrote, unread first
 * in bold. The server is the protection (shops_talk_view / shops_send_talk_message): only the two sides read or write,
 * and the contact-leak filter and the block check run there.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Flag, MessageCircle, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { ErrorState } from "@/components/ui/ErrorState";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { talkTime } from "@/lib/declutter/talkTime";
import { UNREAD_MARK } from "@/components/messages/ConversationRow";
import { rowAge } from "@/components/messages/rowAge";
import "@/lib/i18n/enMessages";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { blockShopTalkOther, fetchMyShopTalks, fetchShopTalk, markShopTalkRead, MY_SHOP_TALKS_KEY, openShopOrderTalk, openShopRequestTalk, openShopTalk, sendShopTalkMessage, type ShopTalkView } from "@/lib/shops/talk";
import { focusSheetItself } from "@/components/declutter/focusSheetItself";
import { ShopCard } from "./ShopProfile";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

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
  const set = (id: string | null) => {
    // SHO-410: a sheet this app opened with a push closes by going back over it, so the first Back afterwards
    // leaves the page instead of landing on an identical copy. A sheet opened from a link keeps the replace.
    if (!id && (location.state as { talkPushed?: boolean } | null)?.talkPushed) { navigate(-1); return; }
    const next = new URLSearchParams(params);
    if (id) next.set("talk", id); else { next.delete("talk"); next.delete("ask"); }
    setParams(next, id ? { state: { talkPushed: true } } : { replace: true });
  };
  return [talkId && UUID.test(talkId) ? talkId : null, set] as const;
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
    onSuccess: (id) => setTalk(id),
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
  const talks = useQuery({ queryKey: MY_SHOP_TALKS_KEY, queryFn: fetchMyShopTalks });
  const mine = (talks.data ?? []).filter((t) => t.side === "shop");
  return (
    <ShopCard id="shop-messages" title={tr("msg.shop.cardTitle")}>
      {talks.isError ? (
        <ErrorState variant="inline" title={tr("msg.shop.loadFailed")} body={shopsErrorMessage(talks.error)} onRetry={() => void talks.refetch()} />
      ) : talks.isPending ? (
        <p className="text-ds-13 text-muted-foreground" role="status">{tr("msg.shop.loading")}</p>
      ) : mine.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">{tr("msg.shop.ownerEmpty")}</p>
      ) : (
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
      )}
    </ShopCard>
  );
}

/** The thread for ?talk=<id>; closing it takes the parameter off. */
export function ShopTalkFromLink() {
  const [talkId, setTalk] = useTalkParam();
  const [params] = useSearchParams();
  if (!talkId) return null;
  const quote = params.get("ask") === "quote";
  return <ShopTalkSheet talkId={talkId} onClose={() => setTalk(null)} initialDraft={quote ? quoteDraft() : ""} quote={quote} />;
}

/** SHO-406: the sheet's title. "Chat" while loading; "Message this shopper" when the shopper's name is hidden. */
export function shopTalkTitle(t: Pick<ShopTalkView, "side" | "other_label"> | undefined): string {
  if (!t) return tr("msg.shop.loadingTitle");
  if (t.side === "shop" && t.other_label === "A shopper") return tr("msg.shop.thisShopper");
  return tr("msg.shop.titleTo", { name: t.other_label });
}

function ShopTalkSheet({ talkId, onClose, initialDraft = "", quote = false }: { talkId: string; onClose: () => void; initialDraft?: string; quote?: boolean }) {
  useLanguage();
  const webDesktop = useIsWebDesktop();
  const qc = useQueryClient();
  const key = ["shops", "talk", talkId] as const;
  // The newest message this open sheet has marked read: undefined until the first mark ("" for a chat with none).
  const markedNewest = useRef<string | undefined>(undefined);
  // A light poll while the thread is open (the other side's new message shows within 15 seconds).
  const talk = useQuery({ queryKey: key, queryFn: async () => {
    const view = await fetchShopTalk(talkId);
    // Seen = read, marked once per newest message (lead 11-05: the 15 s poll wrote every 15 s while a thread sat
    // open). A failed read mark only leaves the thread bold in the owner's list; the next poll tries again.
    const newest = view.messages[view.messages.length - 1]?.id ?? "";
    if (markedNewest.current !== newest) {
      markedNewest.current = newest;
      void markShopTalkRead(talkId).then(
        () => qc.invalidateQueries({ queryKey: MY_SHOP_TALKS_KEY }),
        () => { markedNewest.current = undefined; },
      );
    }
    return view;
  }, refetchInterval: 15_000 });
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
    mutationFn: () => sendShopTalkMessage(talkId, draft.trim()),
    onSuccess: () => { setDraft(""); setRefusal(null); if (quote) setQuoteSent(true); void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: MY_SHOP_TALKS_KEY }); },
    onError: (err) => setRefusal(shopsErrorMessage(err)),
  });
  const t = talk.data;
  const open = !!t?.open;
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
    if (!last.mine) setAnnounce(tr("msg.shop.newFrom", { name: t.other_label, body: last.body }));
  }, [t]);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page flex max-h-[90dvh] flex-col gap-0 overflow-hidden ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-shop-talk="">
        {/* S2-036: the title and the reply box stay put; only the middle (note + messages) scrolls. */}
        <SheetHero title={t ? shopTalkTitle(t) : tr("msg.shop.loadingTitle")} />
        {talk.isError ? (
          <ErrorState variant="inline" title={tr("msg.shop.chatFailed")} body={shopsErrorMessage(talk.error)} onRetry={() => void talk.refetch()} />
        ) : talk.isPending || !t ? (
          <p className="mt-2 text-ds-14 text-muted-foreground">{tr("msg.shop.loading")}</p>
        ) : (
          <>
          <div ref={listRef} className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain" data-shop-talk-scroll="">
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
            <ol className="space-y-2" aria-label={tr("msg.shop.listLabel")}>
              {t.messages.length === 0 && (
                <li className="text-ds-13 text-muted-foreground" data-shop-talk-empty="">
                  {t.side === "shop" ? tr("msg.shop.emptyShopSide") : tr("msg.shop.emptyBuyerSide")}
                </li>
              )}
              {t.messages.map((m) => (
                <li key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.mine ? "bg-[hsl(var(--bark)/0.1)]" : "border border-border bg-card"}`}>
                    <p className="text-ds-12 font-semibold text-muted-foreground">{m.mine ? tr("msg.shop.you") : t.other_label} · {talkTime(m.created_at)}</p>
                    <p className="whitespace-pre-wrap break-words text-ds-14 text-foreground">{m.body}</p>
                    {!m.mine && (
                      <Button type="button" variant="ghost" size="sm" data-report-shop-talk-message=""
                        className="mt-0.5 gap-1 px-1 text-ds-11 font-normal tracking-normal text-muted-foreground [&_svg]:size-3"
                        aria-label={tr("msg.shop.reportFrom", { name: t.other_label })} onClick={() => setReporting(m.id)}>
                        <Flag className="h-3 w-3" aria-hidden />
                        {tr("msg.shop.report")}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
            {open && (
              <form id={formId} className="mt-3 shrink-0 space-y-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) send.mutate(); }}>
                <label htmlFor={`shop-talk-${talkId}`} className="block text-ds-13 font-medium">{tr("msg.shop.boxLabel")}</label>
                <Textarea ref={boxRef} id={`shop-talk-${talkId}`} className="min-h-16 w-full rounded-xl border border-input bg-background px-3 py-2 text-ds-14"
                  maxLength={1000} value={draft} onChange={(e) => { setDraft(e.target.value); setRefusal(null); }}
                  aria-invalid={refusal ? true : undefined}
                  aria-describedby={`shop-talk-count-${talkId}${refusal ? ` shop-talk-refusal-${talkId}` : ""}`} />
                {/* S2-025: the 1,000-character limit is shown, not a silent cut. */}
                <p id={`shop-talk-count-${talkId}`} className="text-right text-ds-12 text-muted-foreground" data-shop-talk-count="">
                  {draft.length}/1000
                </p>
                {quoteSent && <p className="text-ds-13 text-muted-foreground" role="status" data-shop-talk-quote-sent="">{tr("msg.shop.quoteSent", { shop: t.other_label })}</p>}
                {refusal && <p id={`shop-talk-refusal-${talkId}`} role="alert" className="text-ds-13 text-destructive-ink">{refusal}</p>}
              </form>
            )}
          </>
        )}
        <SheetFooter className="mt-4 shrink-0">
          <SheetSecondaryAction onClick={onClose}>{tr("msg.shop.close")}</SheetSecondaryAction>
          {open && (
            <SheetPrimaryAction type="submit" form={formId} disabled={send.isPending || draft.trim().length === 0}>
              {send.isPending ? tr("msg.shop.sending") : tr("msg.shop.send")}
            </SheetPrimaryAction>
          )}
        </SheetFooter>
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
