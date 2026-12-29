/**
 * Message the owner of a home (audit 11-05 A-H1, docs/NOT-LAUNCHED.md Q2209; server 20261106182837_homes_talk), and the
 * chat between a landlord and a tenant about their home (HOM-23, 20261228141836). A member's "Message the owner" on a
 * listing page opens their one thread about that listing over the page (?talk=<id>). A tenancy's chat, and any Homes
 * chat opened from Messages or a notice, uses ?home_talk=<id>: under Messages, ?talk= is a Shops chat.
 * The server is the protection (rentals_talk_view / rentals_send_talk_message): only the two sides
 * read or write, each sees only the other's first name (42 U.S.C. 3604(c); La. R.S. 51:2606), and the contact-leak
 * filter (owner Q49) and the block check run there. A for-sale thread carries the wire-fraud line (audit D-M1).
 */
import { lazy, Suspense, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { ErrorState } from "@/components/ui/ErrorState";
import { Textarea } from "@/components/ui/textarea";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { talkTime } from "@/lib/declutter/talkTime";
import { dropFirstRows } from "@/lib/firstRowsHandoff";
import { fetchHomeTalk, homeTalkErrorMessage, markHomeTalkRead, MY_HOME_TALKS_KEY, openHomeTalk, sendHomeTalkMessage, wireFraudLine } from "@/lib/rentals/talk";
import { focusSheetItself } from "@/components/declutter/focusSheetItself";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type TalkParam = "talk" | "home_talk";

function useTalkParam(param: TalkParam) {
  const [params, setParams] = useSearchParams();
  const talkId = params.get(param);
  const set = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set(param, id); else next.delete(param);
    setParams(next, { replace: !id });
  };
  return [talkId && UUID.test(talkId) ? talkId : null, set] as const;
}

/** "Message the owner" on someone else's listing: opens (or makes) the member's thread about it. */
export function HomeMessageButton({ listingId }: { listingId: string }) {
  const [, setTalk] = useTalkParam("talk");
  const open = useMutation({ mutationFn: () => openHomeTalk(listingId), onSuccess: (id) => setTalk(id) });
  return (
    <div className="space-y-1 px-1" data-home-message-owner="">
      <Button type="button" className="rounded-full" disabled={open.isPending} onClick={() => open.mutate()}>
        <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden />
        {t("hm.talk.messageOwner")}
      </Button>
      {/* HOM-31: how a renter goes on from here. Viewings and applications aren't built: the owner and the member agree in the chat. */}
      <p className="text-ds-13 text-muted-foreground">{t("hm.talk.setViewing")}</p>
      {open.isError && <p role="alert" className="text-ds-13 text-destructive-ink">{homeTalkErrorMessage(open.error)}</p>}
    </div>
  );
}

/** The thread the page's link names; closing it takes the parameter off. */
export function HomeTalkFromLink({ param = "talk" }: { param?: TalkParam }) {
  const [talkId, setTalk] = useTalkParam(param);
  if (!talkId) return null;
  return <HomeTalkSheet key={talkId} talkId={talkId} onClose={() => setTalk(null)} />;
}

function HomeTalkSheet({ talkId, onClose }: { talkId: string; onClose: () => void }) {
  const webDesktop = useIsWebDesktop();
  const qc = useQueryClient();
  const key = ["rentals", "talk", talkId] as const;
  // The newest message this open sheet has marked read: undefined until the first mark ("" for a chat with none).
  const markedNewest = useRef<string | undefined>(undefined);
  // A light poll while the thread is open (the other side's new message shows within 15 seconds). Seen = read,
  // marked once per newest message, as in Shops (the poll does not write every 15 s).
  const talk = useQuery({ queryKey: key, queryFn: async () => {
    const view = await fetchHomeTalk(talkId);
    const newest = view.messages[view.messages.length - 1]?.id ?? "";
    if (markedNewest.current !== newest) {
      markedNewest.current = newest;
      // A failed read mark only leaves the thread bold in Messages; the next poll tries again.
      void markHomeTalkRead(talkId).then(
        () => { dropFirstRows("home"); return qc.invalidateQueries({ queryKey: MY_HOME_TALKS_KEY }); },
        () => { markedNewest.current = undefined; },
      );
    }
    return view;
  }, refetchInterval: 15_000 });
  const [draft, setDraft] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  // The other side's message can be reported (home_talk_message, 20261106191100; the server refuses your own).
  const [reporting, setReporting] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => sendHomeTalkMessage(talkId, draft.trim()),
    onSuccess: () => { setDraft(""); setRefusal(null); void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: MY_HOME_TALKS_KEY }); },
    onError: (err) => setRefusal(homeTalkErrorMessage(err)),
  });
  const v = talk.data;
  const open = !!v?.open;
  const home = v?.listing_kind === "home";
  const formId = `home-talk-form-${talkId}`;
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page max-h-[90dvh] overflow-y-auto ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-home-talk="">
        <SheetHero title={v ? t("hm.chat.with", { name: v.other_label }) : t("hm.talk.messages")} />
        {talk.isError && !v ? (
          <ErrorState variant="inline" title={t("hm.talk.loadFailed")} body={homeTalkErrorMessage(talk.error)} onRetry={() => void talk.refetch()} />
        ) : !v ? (
          <p className="mt-2 text-ds-14 text-muted-foreground" role="status">{t("hm.talk.loading")}</p>
        ) : (
          <div className="mt-2 space-y-3">
            <p className="truncate text-ds-13 font-medium text-muted-foreground" title={v.listing_headline}>{t("hm.talk.about", { home: v.listing_headline })}</p>
            <p className="rounded-xl px-3 py-2 text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }}>
              {t(home ? (v.side === "member" ? "hm.talk.privateLandlord" : "hm.talk.privateTenant") : v.side === "member" ? "hm.talk.privateOwner" : "hm.talk.privateMember")}
            </p>
            {v.listing_kind === "sale" && (
              <p className="rounded-xl border border-border bg-card px-3 py-2 text-ds-13 font-medium text-foreground" data-home-talk-wire="">
                {wireFraudLine()}
              </p>
            )}
            {!open && (
              <p className="rounded-xl border border-border bg-card px-3 py-2 text-ds-13 text-foreground" data-home-talk-closed="">
                {t("hm.talk.closed")}
              </p>
            )}
            <ol className="space-y-2" aria-label={t("hm.talk.messages")}>
              {v.messages.length === 0 && <li className="text-ds-13 text-muted-foreground">{t(home ? "hm.talk.emptyHome" : "hm.talk.empty")}</li>}
              {v.messages.map((m) => (
                <li key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.mine ? "bg-[hsl(var(--bark)/0.1)]" : "border border-border bg-card"}`}>
                    <p className="text-ds-12 font-semibold text-muted-foreground">{m.mine ? t("hm.talk.you") : v.other_label} · {talkTime(m.created_at)}</p>
                    <p className="whitespace-pre-wrap break-words text-ds-14 text-foreground">{m.body}</p>
                    {!m.mine && (
                      <Button type="button" variant="ghost" size="sm" data-report-home-talk-message=""
                        className="mt-0.5 gap-1 px-1 text-ds-11 font-normal tracking-normal text-muted-foreground [&_svg]:size-3"
                        aria-label={t("hm.talk.reportAria", { name: v.other_label })} onClick={() => setReporting(m.id)}>
                        <Flag className="h-3 w-3" aria-hidden />
                        {t("hm.talk.report")}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            {/* HOM-31: the owner's next step with someone who wrote about a home for rent. The invite is made on the unit. */}
            {v.listing_kind === "rent" && v.side === "owner" && v.messages.length > 0 && (
              <p className="text-ds-13 text-muted-foreground" data-home-talk-invite="">
                {t("hm.talk.inviteHint", { name: v.other_label })}{" "}
                <Link to="/rentals?tab=own" className="font-semibold text-foreground underline underline-offset-2">{t("hm.talk.inviteGo")}</Link>
              </p>
            )}
            {open && (
              <form id={formId} className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) send.mutate(); }}>
                <label htmlFor={`home-talk-${talkId}`} className="block text-ds-13 font-medium">{t("hm.talk.message")}</label>
                <Textarea id={`home-talk-${talkId}`} className="min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-ds-14"
                  maxLength={1000} value={draft} onChange={(e) => { setDraft(e.target.value); setRefusal(null); }}
                  aria-invalid={refusal ? true : undefined} aria-describedby={refusal ? `home-talk-refusal-${talkId}` : undefined} />
                {refusal && <p id={`home-talk-refusal-${talkId}`} role="alert" className="text-ds-13 text-destructive-ink">{refusal}</p>}
              </form>
            )}
          </div>
        )}
        <SheetFooter className="mt-4">
          <SheetSecondaryAction onClick={onClose}>{t("hm.close")}</SheetSecondaryAction>
          {open && (
            <SheetPrimaryAction type="submit" form={formId} disabled={send.isPending || draft.trim().length === 0}>
              {send.isPending ? t("hm.req.sending") : t("hm.send")}
            </SheetPrimaryAction>
          )}
        </SheetFooter>
        {reporting && (
          <Suspense fallback={null}>
            <ReportDialog open onClose={() => setReporting(null)} reportedType="home_talk_message" reportedId={reporting} />
          </Suspense>
        )}
      </SheetContent>
    </Sheet>
  );
}
