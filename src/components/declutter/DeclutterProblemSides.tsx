/**
 * D2-3 (audit 1b #3): both sides of a reported problem on the order card. The side that did not report sees the
 * reason, the words and the photos, and adds their own side (declutter_problem_add_side, 20261029225634); the
 * reporter sees the other side's answer. Louisiana Helpr reads both before it decides.
 *
 * Reads the order's newest problem through declutter_order_problem (audit 1030 DB-1: the two sides and admins, only
 * the columns below; the old direct select("*") was refused for every member on prod); shows nothing once it is decided
 * (DeclutterProblemDecided below then says what Louisiana Helpr decided, DB-12). Photos are signed links (the bucket is private).
 *
 * B100 (owner 2026-10-30, 20261030134109): the member who reported it can "Take back my report" (with a confirm)
 * while it is open, as the buyer or the seller. The money hold lifts and the 24-hour clocks run on; a withdrawn
 * problem shows nothing here, like a decided one.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { addProblemSide, fetchMyHandover, fetchOrderProblem, handoverPhotoUrl, withdrawProblem, type OrderProblem } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { FallbackImg } from "./FallbackImg";
import { ProblemPhotoPicker, uploadProblemPhotos } from "./DeclutterProblemPhotos";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/ui/ErrorState";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import type { MsgKey } from "@/lib/i18n/en";
import { fetchMyRefundedCents } from "@/lib/declutter/refundedCents";
import { fetchRefundRequestView } from "@/lib/declutter/refundRequests";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { t as tNow, useLanguage } from "@/lib/i18n/language";
// Audit 11-30 #7 (High): both sides' box, the decision, the toasts and the confirm in the reader's language ("dpr.*").
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclPanels";

const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-13";

export function ProblemPhotos({ paths }: { paths: string[] }) {
  const urls = useQuery({
    queryKey: ["declutter", "problem-photos", paths],
    queryFn: async () => Promise.all(paths.map((p) => handoverPhotoUrl(p))),
    enabled: paths.length > 0,
    staleTime: 5 * 60_000,
  });
  const srcs = urls.data ?? [];
  // Owner 11-13: a problem photo opens in the app's own viewer, never the signed URL in Safari.
  const { t } = useLanguage();
  const { open, viewer } = useInAppPhotoViewer(srcs, srcs.map((_, i) => t("dpr.photo", { n: i + 1 })));
  if (paths.length === 0) return null;
  // DEC-247 (fix queue 12-03 Q4-95): failed photo links showed no photos and no word.
  if (urls.isError) return <ErrorState variant="inline" title={t("dpr.photosErr")} body={declutterErrorMessage(urls.error)} onRetry={() => void urls.refetch()} />;
  return (
    <div className="flex flex-wrap gap-2" data-problem-photos="">
      {(urls.data ?? []).map((u, i) => u
        ? <PhotoOpenButton key={paths[i]} onClick={() => open(i)} aria-label={t("dpr.openPhoto", { n: i + 1 })} className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><FallbackImg src={u} alt={t("dpr.photo", { n: i + 1 })} className="h-16 w-16 rounded-lg object-cover bg-photo-empty" /></PhotoOpenButton>
        : null)}
      {viewer}
    </div>
  );
}

/**
 * Audit 1030 DB-12: what Louisiana Helpr decided, on the card itself (it said only "Handed over."). The same words as
 * the "Louisiana Helpr decided" notices (declutter_admin_decide_problem); a refund's amount stays in its own notice.
 */
const DECIDED_WORDS: Record<NonNullable<OrderProblem["decision"]>, Record<"buyer" | "seller", MsgKey>> = {
  pay_seller: { buyer: "dpr.dec.pay_seller.buyer", seller: "dpr.dec.pay_seller.seller" },
  refund_buyer: { buyer: "dpr.dec.refund_buyer.buyer", seller: "dpr.dec.refund_buyer.seller" },
  refund_part: { buyer: "dpr.dec.refund_part.buyer", seller: "dpr.dec.refund_part.seller" },
  delivery_damage: { buyer: "dpr.dec.delivery_damage.buyer", seller: "dpr.dec.delivery_damage.seller" },
  // DEC-204 (20261207034903): sent to another Helpr after a Helpr's "the seller wasn't there".
  redeliver: { buyer: "dpr.dec.redeliver.buyer", seller: "dpr.dec.redeliver.seller" },
};

export function DeclutterProblemDecided({ orderId, side, errorShownBelow = false }: { orderId: string; side: "buyer" | "seller";
  /** DEC-247 (Q4-95): the card's open body holds DeclutterProblemSides, which already says the read failed. */
  errorShownBelow?: boolean }) {
  const { t } = useLanguage();
  const problem = useQuery({ queryKey: ["declutter", "problem", orderId], queryFn: () => fetchOrderProblem(orderId) });
  const p = problem.data;
  const words = p?.status === "decided" && p.decision ? DECIDED_WORDS[p.decision]?.[side] : undefined;
  // FTU-0819 / FTU-1178 (fix queue 12-03 Q3-43): a refund said "A separate notice says how much". The buyer's card now
  // says the amount (declutter_my_refunded_cents: the buyer's own orders only, the same read as BuyingOrders). Until the
  // refund is recorded (0 or no answer yet) it keeps the old words; the seller has no read of it and keeps theirs.
  const refundDecision = p?.decision === "refund_buyer" || p?.decision === "refund_part";
  const refunded = useQuery({
    queryKey: ["declutter", "my-refunded-cents", orderId],
    queryFn: () => fetchMyRefundedCents([orderId]),
    enabled: side === "buyer" && p?.status === "decided" && refundDecision,
  });
  // DEC-247 (Q4-95): a failed read hid the decision line with no word.
  if (problem.isError && !errorShownBelow) return <ErrorState variant="inline" title={t("dpr.loadErr")} body={declutterErrorMessage(problem.error)} onRetry={() => void problem.refetch()} />;
  if (!words) return null;
  const back = refundDecision && side === "buyer" ? refunded.data?.get(orderId) ?? 0 : 0;
  const line = back > 0 ? t("dpr.dec.refundAmt.buyer", { amount: formatPrice(back) }) : t(words);
  // FTUD-77: a decision with no next step; one link to support with the order already in the subject line.
  const subject = t("dpr.decidedSubject", { ref: orderId.slice(0, 8).toUpperCase() });
  return (
    <div className="space-y-1">
      <p className="text-ds-13" data-problem-decided=""><span className="font-semibold">{t("dpr.decidedLabel")}</span> {line}</p>
      <p className="text-ds-13"><Link to={`/support?topic=message&subject=${encodeURIComponent(subject)}`} className="font-medium underline underline-offset-2" data-problem-decided-support="">{t("dpr.decidedQuestions")}</Link></p>
    </div>
  );
}

/**
 * Audit 11-30 #78 (chip-poster-e2e-Toanswer-375-3.png): a refund request sent on to us adds "[Refund request: <why>]" to
 * the buyer's own words (declutter_refund_request_to_admin), and it showed inside their quote. The system note is split
 * off and said on its own line, in the reader's language for the reasons the server writes.
 */
const REFUND_NOTE = /\s*\[Refund request: ([^\]]*)\]\s*$/;
function splitRefundNote(note: string): { words: string; why: string | null } {
  const m = REFUND_NOTE.exec(note);
  return m ? { words: note.slice(0, m.index).trim(), why: m[1].trim() } : { words: note, why: null };
}
function refundWhyWords(why: string, t: typeof tNow): string {
  if (why === "the seller did not answer in 24 hours") return t("dpr.why.noAnswer");
  if (why === "the seller agreed to a full refund but did not confirm getting the item back within 3 days") return t("dpr.why.noReturn");
  // DEC-260: the words declutter_refund_request_sweep writes now.
  if (why === "the seller agreed to a full refund but did not confirm getting the item back in time") return t("dpr.why.noReturnTime");
  if (why === "the buyer dropped the item off with a photo but the seller did not confirm getting it back") return t("dpr.why.droppedNoConfirm");
  const unanswered = /^the seller offered (\$[\d.,]+) back and the buyer did not answer in 24 hours$/.exec(why);
  if (unanswered) return t("dpr.why.offerUnanswered", { amount: unanswered[1] });
  const offered = /^the seller offered (\$[\d.,]+) back and the buyer asked Louisiana Helpr to decide$/.exec(why);
  if (offered) return t("dpr.why.offered", { amount: offered[1] });
  // DEC-250 review (Q4-63): the one tap after the seller's no (declutter_refund_ask_admin), with the buyer's own note
  // kept as they wrote it.
  const declined = /^the seller said no and the buyer asked Louisiana Helpr to decide(?:\. The buyer adds: ([\s\S]*))?$/.exec(why);
  if (declined) return declined[1] ? t("dpr.why.declinedAdds", { note: declined[1].trim() }) : t("dpr.why.declined");
  return why;
}
/** "Sent to us ...: {why}." with no doubled stop when the buyer's note already ends in one ("twice.." / "twice?."). */
function refundWhyLine(why: string, t: typeof tNow): string {
  return t("dpr.refundWhy", { why: refundWhyWords(why, t) }).replace(/([.!?…])\.$/, "$1");
}

export function DeclutterProblemSides({ orderId, side }: { orderId: string; side: "buyer" | "seller" }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const problem = useQuery({ queryKey: ["declutter", "problem", orderId], queryFn: () => fetchOrderProblem(orderId) });
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const send = useMutation({
    // Sent again, the server replaces the earlier words and photos: with no new photo the ones already sent stay.
    mutationFn: async (p: OrderProblem) => addProblemSide(p.id, note.trim(), photos.length ? await uploadProblemPhotos(orderId, photos) : (p.other_side_photo_paths ?? [])),
    onSuccess: () => {
      toast(tNow("dpr.sentToast"));
      setOpen(false);
      setPhotos([]);
      void qc.invalidateQueries({ queryKey: ["declutter", "problem", orderId] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const [takingBack, setTakingBack] = useState(false);
  const takeBack = useMutation({
    mutationFn: (q: OrderProblem) => withdrawProblem(q.id),
    onSettled: () => setTakingBack(false),
    onSuccess: () => {
      toast(tNow("dpr.takenBackToast"));
      // The order card's hold, refund panel and steps all read from the order, so refresh every Declutter read.
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // DEC-252: the order card's own refund read (same key; never fetched from here). A report that came with a refund
  // request whose return was agreed stays with us (problem_has_return), so it can't be taken back.
  const refund = useQuery({ queryKey: ["declutter", "refund-request", orderId], queryFn: () => fetchRefundRequestView(orderId), enabled: false });
  // DEC-263: a seller taking back their own report while the buyer's no-show report is past its answer time is closed
  // against at the next sweep (refund + strike). Read when the confirm opens, so the sheet can say so first.
  const handover = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId), enabled: takingBack && side === "seller" });
  const noShowLapsed = side === "seller" && !!handover.data?.no_show_reported_at && !!handover.data.no_show_answer_by
    && new Date(handover.data.no_show_answer_by).getTime() <= Date.now();
  const p = problem.data;
  // DEC-247 (Q4-95): a failed read hid "Take back my report" and "Add your side" with no word. This box is on every order
  // card (DeclutterHandoverViews), so it says so once; DeclutterProblemDecided reads the same query and stays quiet.
  if (problem.isError) return <ErrorState variant="inline" title={t("dpr.loadErr")} body={declutterErrorMessage(problem.error)} onRetry={() => void problem.refetch()} />;
  if (!p || p.status !== "open") return null;
  const mine = p.reporter_side === side;
  const req = refund.data?.request;
  const returnAgreed = !!req && req.status === "to_admin" && !!req.return_way && (req.problem_id ?? p.id) === p.id;
  // NIGHT-BUYINGopenpr-8: this box said "You reported a problem: It's damaged." under the note's "Damaged, reported by
  // you." The note (ProblemOpenNote) says what and who once; this box shows each side's own words and photos.
  const whose: MsgKey = mine ? "dpr.whose.you" : p.reporter_side === "buyer" ? "dpr.whose.buyer" : p.reporter_side === "seller" ? "dpr.whose.seller" : p.reporter_side === "system" ? "dpr.whose.system" : "dpr.whose.helpr";
  const other = side === "buyer" ? "seller" : "buyer";
  // A buyer's no-show report: the seller's words are an answer to it.
  const noShow = p.reason === "no_show" && p.reporter_side === "buyer";
  const reportNote = splitRefundNote(p.note ?? "");
  return (
    <section className="space-y-2 rounded-xl border border-border p-3" data-problem-sides="">
      <p className="text-ds-13">
        <span className="font-semibold">{t(whose)}</span> "{reportNote.words}"
      </p>
      {reportNote.why && <p className="text-ds-13 text-muted-foreground" data-problem-refund-why="">{refundWhyLine(reportNote.why, t)}</p>}
      <ProblemPhotos paths={p.photo_paths ?? []} />
      {p.other_side_note && (
        <div className="space-y-1" data-problem-other-side="">
          <p className="text-ds-13"><span className="font-semibold">{t(noShow ? (mine ? (`dpr.answered.${other}` as const) : "dpr.youAnswered") : mine ? (`dpr.otherSide.${other}` as const) : "dpr.yourSide")}</span> "{p.other_side_note}"</p>
          <ProblemPhotos paths={p.other_side_photo_paths ?? []} />
        </div>
      )}
      {mine && (p.reporter_side === "buyer" || p.reporter_side === "seller") && (returnAgreed
        ? <p className="text-ds-13 text-muted-foreground" data-problem-return-agreed="">{t("dpr.returnAgreed")}</p>
        : (
        <Button type="button" variant="outline" size="sm" disabled={takeBack.isPending} onClick={() => setTakingBack(true)}>
          {t("dpr.takeBack")}
        </Button>
      ))}
      <ConfirmSheet open={takingBack} title={t("dpr.takeBackTitle")} confirmLabel={t("dpr.takeBackConfirm")} cancelLabel={t("dpr.keepReport")}
        pending={takeBack.isPending} onConfirm={() => takeBack.mutate(p)} onClose={() => setTakingBack(false)} testId="take-back-report">
        {t(side === "buyer" ? "dpr.takeBackBody.buyer" : "dpr.takeBackBody.seller")}
        {noShowLapsed && <span className="mt-2 block font-semibold text-destructive-ink" data-take-back-no-show-lapsed="">{t("dpr.takeBackNoShowLapsed")}</span>}
      </ConfirmSheet>
      {!mine && !open && (
        <Button type="button" variant="outline" size="sm" onClick={() => { setNote(p.other_side_note ?? ""); setOpen(true); }}>
          {t(p.other_side_note ? "dpr.changeSide" : "dpr.addSide")}
        </Button>
      )}
      {!mine && open && (
        <div className="space-y-2">
          <label htmlFor={`dcl-side-${orderId}`} className="block text-ds-11 font-medium">{t("dpr.sideLabel")}</label>
          <Textarea id={`dcl-side-${orderId}`} className={input} maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          <ProblemPhotoPicker files={photos} onChange={setPhotos} disabled={send.isPending} />
          {(p.other_side_photo_paths ?? []).length > 0 && <p className="text-ds-12 text-muted-foreground">{t("dpr.newPhotos")}</p>}
          {/* DEC-254: a dark Send says why. */}
          {!note.trim() && <p className="text-ds-12 text-muted-foreground" data-side-why="">{t("drr.writeSide")}</p>}
          {/* DEC-267 / DEC-268: the F388 layout (one main button, quiet "Not now" under it); Sending… while photos upload. */}
          <div className="flex flex-col items-start gap-1">
            <Button type="button" variant="primary" size="sm" className="w-full sm:w-auto" disabled={send.isPending || !note.trim()} onClick={() => send.mutate(p)}>{t(send.isPending ? "dpr.sending" : "dpr.send")}</Button>
            <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setOpen(false)}>{t("dpr.notNow")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
