/**
 * The delivery chat (BUY-36): "Message about this delivery" on the Helpr's, buyer's and seller's delivery cards, over the
 * page. Same sheet as the paid-order chat (DeclutterOrderTalk). An ended chat keeps its history and loses the box.
 */
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { ErrorState } from "@/components/ui/ErrorState";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchDeliveryTalk, sendDeliveryMessage, type TalkSide } from "@/lib/helprTasks/talk";
import { chatDraftKey, clearSentDraft, useChatDraft } from "@/components/messages/chatView/useChatDraft";
import { useStayAtNewest } from "@/components/messages/chatView/useStayAtNewest";
import { talkSendKey, useSendOnce } from "./useSendOnce";
import { focusSheetItself } from "./focusSheetItself";
import { ReportTalkMessage, TalkBlocked, useTalkSafety } from "./TalkSafety";
import { Textarea } from "@/components/ui/textarea";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import "@/lib/i18n/enDeclDeliver";

// FTUD-152: the time in the reader's language (was the device's, so English weekdays for a Spanish reader).
const when = (iso: string) => orderWhen(iso);
const WHO: Record<TalkSide, "ddw.talk.helpr" | "ddw.talk.buyer" | "ddw.talk.seller"> = { helpr: "ddw.talk.helpr", buyer: "ddw.talk.buyer", seller: "ddw.talk.seller" };

/** FTU-0981: the button says who is in this chat (all three people), so it never reads like the order's two-person chat. */
const TALK_LABEL: Record<TalkSide, "ddw.talk.btnBuyer" | "ddw.talk.btnSeller" | "ddw.talk.btnHelpr"> = { buyer: "ddw.talk.btnBuyer", seller: "ddw.talk.btnSeller", helpr: "ddw.talk.btnHelpr" };

/** `side`: whose card it sits on (the label names the other two). `label` overrides it. */
/** `quiet` (DEC-215): a text button in the seller card's one row of secondary actions. */
export function DeliveryTalkButton({ taskId, side, label, quiet = false }: { taskId: string; side?: TalkSide; label?: string; quiet?: boolean }) {
  useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Area 06 M11 (11-18): the same size as the order card's Message button beside it (they were mismatched). */}
      <Button type="button" variant={quiet ? "link" : "outline"} size="sm" className={quiet ? "px-0 text-ds-14 font-semibold" : "rounded-full"} onClick={() => setOpen(true)}>{label ?? (side ? tr(TALK_LABEL[side]) : tr("ddw.talk.title"))}</Button>
      {open && <DeliveryTalkSheet taskId={taskId} onClose={() => setOpen(false)} />}
    </>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * FTUD-150: a delivery chat alert (helpr_task_send_message, 20261212015807) links with &delivery_talk=<task id>; this
 * opens that chat over the page, like the order chat's ?order_talk=. Closing it takes the parameter off. The server
 * decides who may read it (the delivery's Helpr, buyer and seller only).
 */
export function DeliveryTalkFromLink() {
  const [params, setParams] = useSearchParams();
  const { user } = useCurrentUser();
  const taskId = params.get("delivery_talk");
  if (!user || !taskId || !UUID.test(taskId)) return null;
  const close = () => {
    const next = new URLSearchParams(params);
    next.delete("delivery_talk");
    setParams(next, { replace: true });
  };
  return <DeliveryTalkSheet key={taskId} taskId={taskId} onClose={close} />;
}

function DeliveryTalkSheet({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const webDesktop = useIsWebDesktop();
  useLanguage();
  const qc = useQueryClient();
  const key = ["declutter", "delivery-talk", taskId] as const;
  const talk = useQuery({ queryKey: key, queryFn: () => fetchDeliveryTalk(taskId), refetchInterval: 15_000 });
  // MNO-15/17 (messages audit 12-27), as in the order chat: opens at the newest message, keeps what was typed.
  const { user } = useCurrentUser();
  const boxKey = chatDraftKey(user?.id ?? null, `delivery-${taskId}`, "talk");
  const [draft, setDraft] = useChatDraft(boxKey);
  // MNO-16: three people are in this chat, so Block is offered with the report of one person's message.
  const safety = useTalkSafety(() => void qc.invalidateQueries({ queryKey: key }), { delivery: true });
  const sheetRef = useRef<HTMLDivElement>(null);
  useStayAtNewest(sheetRef, talk.data?.messages[talk.data.messages.length - 1]);
  const sendKey = talkSendKey("delivery", taskId);
  const send = useMutation({
    mutationKey: sendKey,
    mutationFn: ({ words }: { words: string }) => sendDeliveryMessage(taskId, words),
    onSuccess: (_id, { words }) => { clearSentDraft(boxKey, words); void qc.invalidateQueries({ queryKey: key }); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const { sending, sendOnce } = useSendOnce(sendKey, send.mutate);
  const t = talk.data;
  // F5: neither side of a block can write here, to anyone in it, so the box goes and our team is one tap away.
  const shut = safety.blocked || t?.blocked === true;
  const formId = `delivery-talk-form-${taskId}`;
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent ref={sheetRef} side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page max-h-[90dvh] overflow-y-auto ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-delivery-talk="">
        <SheetHero title={tr("ddw.talk.title")} />
        {talk.isError ? (
          <ErrorState variant="inline" title={tr("ddw.talk.loadErr")} body={declutterErrorMessage(talk.error)} onRetry={() => void talk.refetch()} />
        ) : talk.isPending || !t ? (
          <p className="mt-2 text-ds-14 text-muted-foreground">{tr("ddw.loadingShort")}</p>
        ) : (
          <div className="mt-2 space-y-3">
            <p className="rounded-xl px-3 py-2 text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }}>
              {tr("ddw.talk.note")}
              {!t.open ? ` ${tr("ddw.talk.ended")}` : ""}
            </p>
            <ol className="space-y-2" aria-label={tr("ddw.talk.messages")}>
              {t.messages.length === 0 && <li className="text-ds-13 text-muted-foreground">{tr("ddw.talk.none")}</li>}
              {t.messages.map((m) => (
                <li key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.mine ? "bg-[hsl(var(--bark)/0.1)]" : "border border-border bg-card"}`}>
                    <p className="text-ds-12 font-semibold text-muted-foreground">{m.mine ? tr("ddw.talk.you") : tr(WHO[m.side])} · {when(m.created_at)}{!m.mine && <ReportTalkMessage onReport={() => safety.report(m.id)} />}</p>
                    <p className="whitespace-pre-wrap break-words text-ds-14 text-foreground">{m.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            {t.open && shut && <TalkBlocked />}
            {t.open && !shut && (
              <form id={formId} className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) sendOnce({ words: draft.trim() }); }}>
                <label htmlFor={`delivery-talk-${taskId}`} className="block text-ds-13 font-medium">{tr("ddw.talk.message")}</label>
                <Textarea id={`delivery-talk-${taskId}`} className="min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-ds-14"
                  maxLength={1000} value={draft} onChange={(e) => setDraft(e.target.value)} />
              </form>
            )}
          </div>
        )}
        <SheetFooter className="mt-4 pb-[max(var(--safe-area-bottom,0px),12px)]">
          <SheetSecondaryAction onClick={onClose}>{tr("ddw.close")}</SheetSecondaryAction>
          {t?.open && !shut && (
            <SheetPrimaryAction type="submit" form={formId} disabled={sending || draft.trim().length === 0}>
              {sending ? tr("ddw.talk.sending") : tr("ddw.talk.send")}
            </SheetPrimaryAction>
          )}
        </SheetFooter>
        {safety.dialogs}
      </SheetContent>
    </Sheet>
  );
}
