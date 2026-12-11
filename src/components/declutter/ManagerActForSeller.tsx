/**
 * The manager acts for the seller (owner 11-01, "Manage my Declutter for me"; L32 found manageForSeller had no screen,
 * B162 11-02). Shown under the manager's "<Seller>'s" view, only for the parts the seller turned on:
 *   - offers waiting on the seller: Say no | Accept (respond_offer), each asked first in a ConfirmSheet (FTU-1181); the
 *     seller gets a notice naming the manager either way (declutter_manage, 20261209082211), so the sheet says she is told;
 *   - questions with no answer: an answer box (answer_question; the buyer sees "<Manager> (helping <Seller>)");
 *   - drafts: Send to <Seller> for OK (submit_for_approval). The manager never posts: the seller approves each one from
 *     her "Waiting for your OK" list (owner 11-01 5:05 PM), and the server refuses a change while she is deciding.
 *     DEC-516 point b (fix queue 12-03): a draft waiting for her says so (no button), and one she sent back shows her
 *     note (overview.submissions, 20261203175352).
 * Every call goes through declutter_manage, which checks the grant and the part on the server.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatPrice } from "@/lib/declutter/distance";
import { userFacingError } from "@/lib/userFacingError";
import { manageForSeller, type ManagedOverview, type ManagerGrant } from "@/lib/declutter/managerMode";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclOffers";
import { ConfirmSheet } from "./DeclutterConfirmSheet";

type Props = { g: ManagerGrant; o: ManagedOverview; refresh: () => void };

function OfferRow({ g, offer, title, refresh }: Props & { offer: ManagedOverview["offers"][number]; title: string }) {
  // FTU-1181 / FTU-0876 (fix queue 12-03): accepting sells HER item and closes every other offer, so the manager is
  // asked first, as the seller's own Accept asks (DeclutterOffersSection, dof.sellFor / dof.sellBody); Say no asks too.
  const [asking, setAsking] = useState<"accept" | "decline" | null>(null);
  const answer = useMutation({
    mutationFn: (action: "accept" | "decline") => manageForSeller(g.seller_id, "respond_offer", { offer_id: offer.id, action }),
    onSuccess: (_r, action) => { setAsking(null); toast(action === "accept" ? t("dsl.mgr.offerAccepted") : t("dsl.mgr.offerDeclined")); refresh(); },
    onError: (e: unknown) => toast(userFacingError(e, t("dsl.mgr.offerFailed"))),
  });
  const price = formatPrice(offer.amount_cents);
  return (
    <li className="flex flex-wrap items-center gap-3 py-2" data-act-offer={offer.id}>
      <p className="min-w-[12rem] flex-1 text-ds-14">{t("dsl.mgr.offeredFor", { buyer: offer.buyer_first_name, price, title })}</p>
      <Button variant="outline" className="rounded-full" disabled={answer.isPending} onClick={() => setAsking("decline")}>{t("dof.sayNo")}</Button>
      <Button className="rounded-full" disabled={answer.isPending} onClick={() => setAsking("accept")}>{t("dof.accept")}</Button>
      <ConfirmSheet open={asking === "accept"} pending={answer.isPending} onConfirm={() => answer.mutate("accept")} onClose={() => setAsking(null)}
        title={t("dsl.mgr.sellFor", { seller: g.seller_first_name, title, price })}
        confirmLabel={t("dof.accept")} cancelLabel={t("dof.notNow")} testId="manager-accept-offer">
        {t("dsl.mgr.sellBodyTold", { title, seller: g.seller_first_name })}
      </ConfirmSheet>
      <ConfirmSheet open={asking === "decline"} pending={answer.isPending} onConfirm={() => answer.mutate("decline")} onClose={() => setAsking(null)}
        title={t("dof.noTitle", { amount: price })} confirmLabel={t("dof.sayNo")} cancelLabel={t("dof.notNow")} testId="manager-decline-offer">
        {t("dsl.mgr.noBodyTold", { title, seller: g.seller_first_name })}
      </ConfirmSheet>
    </li>
  );
}

function QuestionRow({ g, q, title, refresh }: Props & { q: ManagedOverview["questions"][number]; title: string }) {
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: () => manageForSeller(g.seller_id, "answer_question", { question_id: q.id, answer: text.trim() }),
    onSuccess: () => { toast(t("dsl.mgr.answerSent")); setText(""); refresh(); },
    onError: (e: unknown) => toast(userFacingError(e, t("dsl.mgr.answerSendFailed"))),
  });
  return (
    <li className="py-2" data-act-question={q.id}>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }}>
        <label htmlFor={`act-answer-${q.id}`} className="block text-ds-14">
          <span className="font-medium">{title}:</span> {q.question}
        </label>
        <Textarea id={`act-answer-${q.id}`} className="min-h-20" maxLength={500} value={text}
          onChange={(e) => setText(e.target.value)} placeholder={t("dsl.mgr.answerFor", { seller: g.seller_first_name })} />
        <div className="flex justify-end">
          <Button type="submit" className="rounded-full" disabled={!text.trim() || send.isPending}>{t("dsl.mgr.sendAnswer")}</Button>
        </div>
      </form>
    </li>
  );
}

function DraftRow({ g, o, item, refresh }: Props & { item: ManagedOverview["items"][number] }) {
  const sub = o.submissions?.find((s) => s.item_id === item.id);
  const seller = g.seller_first_name;
  const submit = useMutation({
    mutationFn: () => manageForSeller(g.seller_id, "submit_for_approval", { item_id: item.id }),
    onSuccess: () => { toast(t("dsl.mgr.sentTo", { seller: g.seller_first_name })); refresh(); },
    onError: (e: unknown) => toast(userFacingError(e, t("dsl.mgr.sendFailed"))),
  });
  return (
    <li className="flex flex-wrap items-center gap-3 py-2" data-act-draft={item.id}>
      <div className="min-w-[12rem] flex-1">
        <p className="truncate text-ds-14">{item.title}</p>
        {sub?.status === "waiting" && <p className="text-ds-13 text-muted-foreground" data-act-draft-waiting="">{t("dsl.mgr.draftWaiting", { seller })}</p>}
        {sub?.status === "sent_back" && (
          <p className="text-ds-13 text-muted-foreground" data-act-draft-sent-back="">
            {sub.note ? t("dsl.mgr.sentBackNote", { seller, note: sub.note }) : t("dsl.mgr.sentBack", { seller })}
          </p>
        )}
      </div>
      {sub?.status !== "waiting" && (
        <Button className="rounded-full" disabled={submit.isPending} onClick={() => submit.mutate()}>{t("dsl.mgr.sendForOk", { seller })}</Button>
      )}
    </li>
  );
}

export function ManagerActForSeller({ g, o, refresh }: Props) {
  const titleOf = (id: string) => o.items.find((i) => i.id === id)?.title ?? t("dsl.mgr.anItem");
  const offers = o.parts.offers ? o.offers.filter((x) => x.awaiting === "seller") : [];
  const questions = o.parts.messages ? o.questions.filter((x) => !x.answer) : [];
  const drafts = o.parts.list ? o.items.filter((i) => i.status === "draft") : [];
  if (offers.length + questions.length + drafts.length === 0) return null;
  return (
    <div className="space-y-3" data-manager-act="">
      {offers.length > 0 && (
        <div>
          <h3 className="text-ds-14 font-semibold">{t("dsl.mgr.offersHead")}</h3>
          <ul className="divide-y divide-border">
            {offers.map((x) => <OfferRow key={x.id} g={g} o={o} refresh={refresh} offer={x} title={titleOf(x.item_id)} />)}
          </ul>
        </div>
      )}
      {questions.length > 0 && (
        <div>
          <h3 className="text-ds-14 font-semibold">{t("dsl.mgr.questionsHead")}</h3>
          <ul className="divide-y divide-border">
            {questions.map((q) => <QuestionRow key={q.id} g={g} o={o} refresh={refresh} q={q} title={titleOf(q.item_id)} />)}
          </ul>
        </div>
      )}
      {drafts.length > 0 && (
        <div>
          <h3 className="text-ds-14 font-semibold">{t("dsl.mgr.draftsHead")}</h3>
          <ul className="divide-y divide-border">
            {drafts.map((i) => <DraftRow key={i.id} g={g} o={o} refresh={refresh} item={i} />)}
          </ul>
        </div>
      )}
    </div>
  );
}
