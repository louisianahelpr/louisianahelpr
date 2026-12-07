/**
 * BUY-2 (owner 10-31): no Helpr took the delivery, so the sale became a pickup at the seller's home. The buyer chooses:
 * book a pickup (the panel below), or cancel for a refund in which the BUYER bears the card fee. The sums are the
 * server's (declutter_no_helpr_choice, the same ones the refund records).
 *
 * soldstates-5 (owner 10-31): the seller's "The Helpr didn't come" on a Helpr delivery, and the Helpr's answer. The
 * buyer's money stays held; the Helpr has 24 hours to answer, or gets a strike and the delivery goes to another Helpr.
 */
import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { answerHelprNoShow, cancelAfterNoHelpr, fetchHelprNoShowReport, fetchNoHelprChoice, reportHelprNoShow } from "@/lib/declutter/noHelpr";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { uploadTaskPhoto } from "@/lib/helprTasks/api";
import { Link } from "react-router-dom";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useFeature } from "@/hooks/useFeature";
import { fetchSetupHelpr, setupKindsFor } from "@/lib/declutter/setupHelpr";
import "@/lib/i18n/enDeclBuy";
import { t } from "@/lib/i18n/language";

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The buyer's choice after no Helpr took the delivery. Nothing for any other order. */
export function NoHelprChoice({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const choice = useQuery({ queryKey: ["declutter", "no-helpr", orderId], queryFn: () => fetchNoHelprChoice(orderId) });
  const [asking, setAsking] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelAfterNoHelpr(orderId),
    onSettled: () => setAsking(false),
    onSuccess: () => {
      toast("Sale cancelled. Your refund is on its way.");
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // FTU-0985 (audit 12-03): a buyer who chose Helpr delivery often has no truck. The same rule as AddHelprPanel (its
  // switch, and "move" among the item's set-up kinds for a home pickup) decides the "No truck?" link; same query key.
  const addHelpr = useFeature("declutter_add_helpr");
  const setup = useQuery({ queryKey: ["declutter", "setup-helpr", orderId], queryFn: () => fetchSetupHelpr(orderId), enabled: addHelpr && !!choice.data });
  const canMove = addHelpr && !!setup.data && setupKindsFor(setup.data.item_details, "pickup_home").includes("move");
  // Under 18 cannot post a job (Q1586(c)): the "No truck?" link to Post a job is greyed and a tap says why.
  const { underAge, explain, gatedProps } = useAgeGate();
  const c = choice.data;
  if (!c) return null;
  // DEC-211 / FTU-0985 / FTU-1164 (audit 12-03): the amount shows on the button, the sheet says why it is less than
  // what was paid (the card cost, owner 10-31; no fee named or numbered), that there is no strike, and the body says
  // booking a pickup time ends the choice (declutter_no_helpr_refusal: pickup_booked).
  return (
    <div className="space-y-2 rounded-xl border border-border px-3 py-2" data-no-helpr-choice="">
      <p className="text-ds-14 font-semibold">{t("dnh.title")}</p>
      <p className="text-ds-13">
        {t("dnh.body", { delivery: formatPrice(c.delivery_refunded_cents), date: when(c.pickup_by) })}
      </p>
      {canMove && (
        <Link to={`/post-job?declutterOrder=${encodeURIComponent(orderId)}&help=move`} className="link-standard text-sm font-semibold underline underline-offset-2" data-no-helpr-move=""
          onClick={(e) => { if (underAge) { e.preventDefault(); explain("post"); } }} {...gatedProps("post")}>
          {t("dnh.noTruck")}
        </Link>
      )}
      <Button type="button" variant="outline" size="sm" className="text-sm font-semibold" disabled={cancel.isPending} onClick={() => setAsking(true)}>
        {t("dnh.cancelBtn", { refund: formatPrice(c.refund_cents) })}
      </Button>
      <ConfirmSheet open={asking} title={t("dnh.sheetTitle")} confirmLabel={t("dnh.sheetConfirm")} cancelLabel={t("dnh.sheetKeep")} pending={cancel.isPending}
        onConfirm={() => cancel.mutate()} onClose={() => setAsking(false)} testId="no-helpr-cancel">
        {t("dnh.sheetBody", { refund: formatPrice(c.refund_cents), delivery: formatPrice(c.delivery_refunded_cents) })}
      </ConfirmSheet>
    </div>
  );
}

/** The seller's "The Helpr didn't come", 15 minutes after the booked pickup time, and where it stands after. */
/** `quiet` (DEC-215): a text button in the seller card's one row of secondary actions. */
export function HelprNoShowReportButton({ orderId, taskId, slotStart, who, quiet = false }: { orderId: string; taskId: string; slotStart: string; who: string; quiet?: boolean }) {
  const qc = useQueryClient();
  const report = useQuery({ queryKey: ["helpr-tasks", "no-show", taskId], queryFn: () => fetchHelprNoShowReport(taskId) });
  const [asking, setAsking] = useState(false);
  const send = useMutation({
    mutationFn: () => reportHelprNoShow(orderId),
    onSettled: () => setAsking(false),
    // Where it stands shows on the card: toasts for a confirmation show nothing (toastPolicy).
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["helpr-tasks"] }); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const r = report.data;
  if (r) {
    return (
      <p role="status" className="basis-full rounded-xl border border-border px-3 py-2 text-ds-13" data-helpr-no-show-told="">
        {r.answered_at
          ? `${who} answered your report. Louisiana Helpr looks at both sides. The buyer's money stays held until then.`
          : r.settled_at
            ? `${who} didn't answer, so they got a strike and the delivery went back up for another Helpr.`
            : `You told us ${who} didn't come. They have until ${when(r.answer_by)} to answer. If they don't, they get a strike and another Helpr can take it. The buyer's money stays held.`}
      </p>
    );
  }
  if (Date.now() < new Date(slotStart).getTime() + 15 * 60_000) return null;
  return (
    <div>
      <Button type="button" variant={quiet ? "link" : "outline"} size="sm" className={quiet ? "px-0 text-ds-14 font-semibold" : "text-sm font-semibold"} disabled={send.isPending} onClick={() => setAsking(true)}>
        The Helpr didn't come
      </Button>
      <ConfirmSheet open={asking} title="The Helpr didn't come?" confirmLabel="Tell them" pending={send.isPending}
        onConfirm={() => send.mutate()} onClose={() => setAsking(false)} testId="helpr-no-show-report">
        We tell {who} now. They have 24 hours to answer. If they don't, they get a strike and another Helpr can take it.
        {" "}The buyer's money stays held.
      </ConfirmSheet>
    </div>
  );
}

/** The Helpr's side: the seller's report and the 24 hours to answer. */
export function HelprNoShowAnswer({ taskId, sourceKind, userId }: { taskId: string; sourceKind?: string; userId?: string }) {
  const qc = useQueryClient();
  const photoId = useId();
  const report = useQuery({ queryKey: ["helpr-tasks", "no-show", taskId], queryFn: () => fetchHelprNoShowReport(taskId) });
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  // An optional photo taken here (live camera, like every task photo), uploaded once per file so a retry after a
  // refused answer does not upload it again. It reaches the admin who decides (shops: 20261107035259).
  const [photo, setPhoto] = useState<File | null>(null);
  const uploaded = useRef<{ file: File; path: string } | null>(null);
  const answer = useMutation({
    mutationFn: async () => {
      if (photo && userId && uploaded.current?.file !== photo) uploaded.current = { file: photo, path: await uploadTaskPhoto(userId, taskId, photo) };
      const photoPath = photo && uploaded.current?.file === photo ? uploaded.current.path : null;
      return answerHelprNoShow(taskId, note.trim(), sourceKind, photoPath);
    },
    onSuccess: () => { setFailed(null); void qc.invalidateQueries({ queryKey: ["helpr-tasks"] }); },
    // On the card, beside the button: it is a deadline with a strike behind it.
    onError: (err) => setFailed(declutterErrorMessage(err)),
  });
  const r = report.data;
  if (!r || r.settled_at) return null;
  if (r.answered_at) {
    return <p role="status" className="text-sm" data-helpr-no-show-answered="">You answered. Louisiana Helpr looks at both sides and tells you what it decides.</p>;
  }
  const noteId = `helpr-no-show-answer-${taskId}`;
  return (
    <div className="space-y-2 rounded-xl border border-border px-3 py-2" data-helpr-no-show-answer="">
      <p className="text-ds-14 font-semibold">{sourceKind === "shop_delivery" ? "The shop" : "The seller"} says you didn't come.</p>
      <p className="text-ds-13 text-muted-foreground">
        Answer by {when(r.answer_by)}. If you don't, you get a strike and the delivery goes to another Helpr. If you answer,
        Louisiana Helpr looks at both sides, and no one gets a strike until they decide.
      </p>
      <label htmlFor={noteId} className="block text-xs font-medium">What happened? Say when you got there.</label>
      <Textarea id={noteId} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded-2xl border border-input glass-field px-3 py-2 text-ds-15" />
      {userId && (
        <>
          <label htmlFor={photoId} className="block text-xs font-medium">A photo taken where you are (optional)</label>
          <PhotoPickButton id={photoId} picked={photo} disabled={answer.isPending} onPick={setPhoto} />
        </>
      )}
      {failed && <p role="alert" className="text-sm text-destructive-ink">{failed}</p>}
      <Button type="button" variant="primary" size="sm" className="text-sm font-semibold" disabled={answer.isPending || !note.trim()} onClick={() => answer.mutate()}>
        I was there
      </Button>
    </div>
  );
}
