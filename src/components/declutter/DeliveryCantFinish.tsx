/**
 * BUY-36: a delivery the Helpr has and can't finish ("Delivery Helpr can't finish after pickup", owner 10-30; migration
 * 20261031231150). The Helpr reports it with a reason; on nobody's fault the buyer fixes it once; then the item goes back
 * to the seller. On the Helpr's fault the buyer picks a full refund, re-posting or collecting it. The rules and the money
 * are the server's; this only asks and says where it stands. toast.success renders nothing, so the card itself says it.
 */
import { Button } from "@/components/ui/button";
import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AddressAutocomplete } from "@/components/postjob/AddressAutocomplete";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { currentPosition } from "@/lib/declutter/position";
import { geocodeAddress } from "@/lib/geocode";
import {
  buyerChooseAfterCantFinish,
  buyerFixDelivery,
  fetchMyDeliveryStrikes,
  fetchTaskView,
  markReturned,
  reportCantFinish,
  sellerReturnAnswer,
  uploadTaskPhoto,
  type CantFinishReason,
  type TaskView,
} from "@/lib/helprTasks/api";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { NextStep } from "@/components/ui/NextStep";
import { invalidateTasks } from "./useTaskSteps";
import { Textarea } from "@/components/ui/textarea";
import { cantFinishLine, stuckReasonLine } from "@/lib/declutter/cantFinishWords";
import { NativeRadio } from "@/components/ui/NativeRadio";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclDeliver";

const input = "w-full rounded-2xl border border-input glass-field px-3 py-2 text-ds-15";
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * The reasons and what each leads to, in the member's language (FTU-1262 / DEC-199, fix queue 12-03 Q1-07: the sheet was
 * English with one translated sentence after it). Words in enDeclDeliver/esDeclDeliver ddv.cf.l.* and ddv.cf.then.*.
 */
type ThenKey = "ddv.cf.then.fix" | "ddv.cf.then.cant_finish" | "ddv.cf.then.admin";
const REASONS: { value: CantFinishReason; then: ThenKey }[] = [
  { value: "wrong_address", then: "ddv.cf.then.fix" },
  { value: "cant_get_in", then: "ddv.cf.then.fix" },
  { value: "nobody_there", then: "ddv.cf.then.fix" },
  { value: "wont_fit", then: "ddv.cf.then.fix" },
  { value: "cant_finish", then: "ddv.cf.then.cant_finish" },
  { value: "damaged", then: "ddv.cf.then.admin" },
  { value: "other", then: "ddv.cf.then.admin" },
];

/**
 * FTU-1262 / DEC-199 (fix queue 12-03 Q1-07): which delivery strike the next one would be, from the Helpr's own count
 * (helpr_my_delivery_strikes). Shared by the Back out sheet and "My vehicle, or I can't finish".
 */
export function nextStrikeLine(current: number): string {
  const next = current + 1;
  if (next === 1) return t("ddv.strikeNext1");
  if (next === 2) return t("ddv.strikeNext2");
  return t("ddv.strikeNextN", { n: next });
}

/** The Helpr's own strike count, as the Deliver tab says it. */
export function strikeCountLine(n: number): string {
  if (n <= 0) return t("ddv.strikes0");
  if (n === 1) return t("ddv.strikes1");
  if (n === 2) return t("ddv.strikes2");
  return t("ddv.strikesN", { n });
}

/** The buyer's and the seller's line on the delivery card, while it is reported (FTU-1163:
 * words only, in a lib so the order card's head can say it without loading this panel). */
export { cantFinishLine };

/** The buyer can only say "I got it" while the item can still reach them. */
export function buyerMayConfirm(v: TaskView): boolean {
  return v.stuck_stage !== "returning" && v.stuck_stage !== "returned" && v.stuck_stage !== "awaiting_choice";
}

function useDone() {
  const qc = useQueryClient();
  return () => invalidateTasks(qc);
}

/** The Helpr's side: "I can't deliver this", and what to do next. On the delivery card and at the route's drop-off stop. */
export function HelprCantFinish({ taskId, userId }: { taskId: string; userId: string }) {
  useLanguage();
  const id = useId();
  const view = useQuery({ queryKey: ["helpr-tasks", "view", taskId], queryFn: () => fetchTaskView(taskId), meta: { persist: false } });
  const done = useDone();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<CantFinishReason | null>(null);
  const [note, setNote] = useState("");
  const report = useMutation({
    mutationFn: () => reportCantFinish(taskId, reason as CantFinishReason, note.trim()),
    onSuccess: () => { setAsking(false); done(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const uploaded = useRef<{ file: File; path: string } | null>(null);
  const back = useMutation({
    mutationFn: async (f: File) => {
      // Location first (a refusal uploads nothing), then the photo once per file.
      const where = await currentPosition();
      if (uploaded.current?.file !== f) uploaded.current = { file: f, path: await uploadTaskPhoto(userId, taskId, f) };
      await markReturned(taskId, uploaded.current.path, where);
    },
    onSuccess: () => { setPhoto(null); done(); },
    onError: (err) => toast.error(err instanceof Error && err.message === "location_required"
      ? t("ddw.step.locSeller")
      : declutterErrorMessage(err)),
  });
  // FTU-1262: which strike "My vehicle, or I can't finish" would be (a failed read only leaves the count out).
  const strikes = useQuery({ queryKey: ["helpr-tasks", "strikes", userId], queryFn: fetchMyDeliveryStrikes, enabled: !!userId });
  const v = view.data;
  if (!v || v.status !== "picked_up" || v.problem_open) return null;
  const stage = v.stuck_stage ?? null;
  const picked = REASONS.find((r) => r.value === reason);
  const needsWords = reason === "damaged" || reason === "other";
  // SHO-252: on a Shops delivery every reason goes to Louisiana Helpr with the money held (no buyer fix, no strike).
  const shop = v.source_kind === "shop_delivery";
  if (stage === "waiting_fix") {
    // A3-23 (owner 11-01 "next step everywhere"): who it waits on, with the fix deadline, as the shared line.
    return (
      <div className="space-y-1" role="status" data-cant-finish="waiting">
        <NextStep value={{ who: "them", text: t("ddw.cf.waitFix"), by: v.stuck_fix_by ? t("ddw.by", { when: when(v.stuck_fix_by) }) : null }} className="!text-ds-15" />
        <p className="text-ds-13">{t("ddw.cf.holdOn")}</p>
      </div>
    );
  }
  if (stage === "returned") {
    return <p className="text-ds-13" role="status" data-cant-finish="returned">{t("ddw.cf.broughtBack")}</p>;
  }
  if (stage === "awaiting_choice") return null;
  if (stage === "returning" || stage === "collecting") {
    return (
      <div className="space-y-2" data-cant-finish="returning">
        {stage === "collecting" && <p className="text-ds-13">{t("ddw.cf.buyerCollects")} <span className="font-medium">"{v.stuck_collect_note}"</span></p>}
        {stage === "returning" && (
          <>
            <p className="text-ds-13">
              {v.stuck_return_by ? t("ddw.cf.takeBackBy", { when: when(v.stuck_return_by) }) : t("ddw.cf.takeBack")}
              {v.pickup_address ? <>: <span className="font-medium">{v.pickup_address}</span></> : ""}.
              {" "}{v.stuck_fault === "helpr" ? t("ddw.cf.notPaid") : t("ddw.cf.paidTrip")}
            </p>
            <label htmlFor={`${id}-back`} className="block text-ds-13 font-semibold">{t("ddw.cf.backPhoto")}</label>
            <PhotoPickButton id={`${id}-back`} picked={photo} disabled={back.isPending} onPick={setPhoto} />
            <Button type="button" variant="primary" size="sm" disabled={back.isPending || !photo} onClick={() => { if (photo) back.mutate(photo); }}>
              {t("ddw.cf.itsBack")}
            </Button>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-2" data-cant-finish="ask">
      {stage === "retrying" && (
        <p className="text-ds-13" role="status">{t("ddw.cf.fixedTry")}{v.stuck_fix_note ? <>: <span className="font-medium">"{v.stuck_fix_note}"</span></> : ""}.</p>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>{t("ddv.cf.cantDeliver")}</Button>
      <ConfirmSheet open={asking} title={t("ddv.cf.askTitle")} confirmLabel={t("ddv.cf.send")} pending={report.isPending} confirmDisabled={!reason || (needsWords && !note.trim())}
        onConfirm={() => report.mutate()} onClose={() => setAsking(false)} testId="delivery-cant-finish">
        <div className="space-y-2 text-left">
          <fieldset className="space-y-1">
            <legend className="sr-only">{t("ddv.cf.askTitle")}</legend>
            {REASONS.map((r) => (
              <label key={r.value} className="flex min-h-11 items-center gap-2 text-ds-13">
                <NativeRadio
                  name={`${id}-reason`} checked={reason === r.value} onChange={() => setReason(r.value)} />
                {t(`ddv.cf.l.${r.value}`)}
              </label>
            ))}
          </fieldset>
          {picked && (
            <p className="text-ds-13 text-muted-foreground" data-cant-finish-then="">
              {[t(shop ? "ddv.cf.then.admin" : picked.then),
                !shop && picked.value === "cant_finish" && strikes.isSuccess ? nextStrikeLine(strikes.data) : null,
                !shop && picked.value === "cant_finish" ? t("ddv.strikeLadder") : null,
                !shop && stage === "retrying" && picked.value !== "cant_finish" && !needsWords ? t("ddv.cf.lastTry") : null,
              ].filter(Boolean).join(" ")}
            </p>
          )}
          <label htmlFor={`${id}-note`} className="block text-ds-11 font-medium">{needsWords ? t("ddv.cf.whatHappened") : t("ddv.cf.anythingToAdd")}</label>
          <Textarea id={`${id}-note`} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={input} />
        </div>
      </ConfirmSheet>
    </div>
  );
}

/** The buyer's side: the one fix, or what happens to an item the Helpr can't finish. */
export function BuyerCantFinishPanel({ taskId, view: v, who }: { taskId: string; view: TaskView; who: string }) {
  useLanguage();
  const id = useId();
  const done = useDone();
  const [note, setNote] = useState("");
  const [address, setAddress] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const fix = useMutation({
    mutationFn: async () => {
      const typed = address.trim();
      if (!typed) return buyerFixDelivery(taskId, note.trim(), null, null);
      const point = await geocodeAddress(typed);
      // Q2552: the member fixes the address from the words below; a designed refusal, not a reported defect.
      if (!point) throw Object.assign(new Error("fix_address_not_found"), { designedRefusal: true });
      return buyerFixDelivery(taskId, note.trim(), typed, { lat: point.latitude, lng: point.longitude });
    },
    onSuccess: () => { setFailed(null); done(); },
    onError: (err) => setFailed(err instanceof Error && err.message === "fix_address_not_found"
      ? t("ddw.cf.addrNotFound")
      : declutterErrorMessage(err)),
  });
  const [choice, setChoice] = useState<"refund" | "repost" | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [where, setWhere] = useState("");
  const choose = useMutation({
    mutationFn: (c: { choice: "refund" | "repost" | "collect"; note: string }) => buyerChooseAfterCantFinish(taskId, c.choice, c.note),
    onSuccess: () => { setChoice(null); setCollecting(false); setFailed(null); done(); },
    onError: (err) => setFailed(declutterErrorMessage(err)),
  });
  if (v.problem_open) return null;
  if (v.stuck_stage === "waiting_fix") {
    return (
      <div className="space-y-2 rounded-xl border border-border p-3" data-cant-finish-fix="">
        {/* FTU-0973: the buyer is told what is wrong before being asked to fix it. */}
        {stuckReasonLine(v, who) && <p className="text-ds-13" data-cant-finish-reason="">{stuckReasonLine(v, who)}</p>}
        {v.stuck_note?.trim() && <p className="text-ds-13 text-muted-foreground" data-cant-finish-note="">{t("ddv.cf.note", { note: v.stuck_note.trim() })}</p>}
        <NextStep value={{ who: "you", text: t("ddw.cf.tellHow", { who }), by: v.stuck_fix_by ? t("ddw.by", { when: when(v.stuck_fix_by) }) : null }} className="!text-ds-15" />
        <label htmlFor={`${id}-address`} className="block text-ds-11 font-medium">{t("ddw.cf.rightAddr")}</label>
        <AddressAutocomplete id={`${id}-address`} value={address} onChange={setAddress} onPick={(p) => setAddress([p.street, p.city, p.state, p.zipCode].filter(Boolean).join(", "))} className={input} ariaLabel={t("ddw.cf.rightAddrAria")} plainWithoutMapKit keepListInView />
        <label htmlFor={`${id}-note`} className="block text-ds-11 font-medium">{t("ddw.cf.helprNeeds")}</label>
        <Textarea id={`${id}-note`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={input} />
        {failed && <p role="alert" className="text-ds-13 text-destructive-ink">{failed}</p>}
        <Button type="button" variant="primary" size="sm" disabled={fix.isPending || (!note.trim() && !address.trim())} onClick={() => fix.mutate()}>{t("ddw.cf.sendTo", { who })}</Button>
      </div>
    );
  }
  if (v.stuck_fault !== "helpr" || !v.stuck_stage || v.stuck_stage === "retrying") return null;
  const chosen = v.stuck_choice;
  const canCollect = v.stuck_stage === "returning" || v.stuck_stage === "collecting";
  return (
    <div className="space-y-2 rounded-xl border border-border p-3" data-cant-finish-choose="">
      {/* A3-23: the buyer's step and its deadline as the shared line (B42: the buttons come with the question they answer). */}
      {!chosen && (
        <NextStep
          value={{ who: "you", text: canCollect ? t("ddw.cf.chooseCollect") : t("ddw.cf.choose"), by: v.stuck_choice_by ? t("ddw.by", { when: when(v.stuck_choice_by) }) : null }}
          className="!text-ds-15"
        />
      )}
      {chosen === "refund" && <p className="text-ds-13" role="status">{t("ddw.cf.choseRefund")}</p>}
      {chosen === "repost" && <p className="text-ds-13" role="status">{t("ddw.cf.choseRepost")}</p>}
      <div className="flex flex-wrap gap-2">
        {chosen !== "refund" && <Button type="button" variant="outline" size="sm" disabled={choose.isPending} onClick={() => setChoice("refund")}>{t("ddw.cf.refundFull")}</Button>}
        {chosen !== "repost" && <Button type="button" variant="outline" size="sm" disabled={choose.isPending} onClick={() => setChoice("repost")}>{t("ddw.cf.findAnother")}</Button>}
        {canCollect && chosen !== "collect" && <Button type="button" variant="outline" size="sm" disabled={choose.isPending} onClick={() => setCollecting(true)}>{t("ddw.cf.illCollect", { who })}</Button>}
      </div>
      {collecting && (
        <div className="space-y-2">
          <label htmlFor={`${id}-where`} className="block text-ds-11 font-medium">{t("ddw.cf.whereMeet")}</label>
          <Textarea id={`${id}-where`} rows={2} maxLength={1000} value={where} onChange={(e) => setWhere(e.target.value)} className={input} />
          <p className="text-ds-13 text-muted-foreground">{t("ddw.cf.collectNote", { who })}</p>
          <Button type="button" variant="primary" size="sm" disabled={choose.isPending || !where.trim()} onClick={() => choose.mutate({ choice: "collect", note: where.trim() })}>{t("ddw.cf.tell", { who })}</Button>
        </div>
      )}
      {failed && <p role="alert" className="text-ds-13 text-destructive-ink">{failed}</p>}
      <ConfirmSheet open={choice !== null} title={choice === "refund" ? t("ddw.cf.refundQ") : t("ddw.cf.anotherQ")} confirmLabel={choice === "refund" ? t("ddw.cf.refundMe") : t("ddw.cf.findAnotherShort")} pending={choose.isPending}
        onConfirm={() => { if (choice) choose.mutate({ choice, note: "" }); }} onClose={() => setChoice(null)} testId="delivery-cant-finish-choice">
        {choice === "refund"
          ? t("ddw.cf.refundBody")
          : t("ddw.cf.repostBody")}
      </ConfirmSheet>
    </div>
  );
}

/** The seller's side: the Helpr says it's back. */
export function SellerReturnPanel({ taskId, view: v, who }: { taskId: string; view: TaskView; who: string }) {
  useLanguage();
  const id = useId();
  const done = useDone();
  const [notBack, setNotBack] = useState(false);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const answer = useMutation({
    mutationFn: (back: boolean) => sellerReturnAnswer(taskId, back, note.trim()),
    onSuccess: () => { setAsking(false); setFailed(null); done(); },
    onError: (err) => { setAsking(false); setFailed(declutterErrorMessage(err)); },
  });
  if (v.stuck_stage !== "returned" || v.problem_open) return null;
  return (
    <div className="space-y-2 rounded-xl border border-border p-3" data-cant-finish-return="">
      <p className="text-ds-13">{t("ddw.cf.saysBack", { who, when: v.return_answer_by ? when(v.return_answer_by) : t("ddw.cf.tomorrow") })}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={answer.isPending} onClick={() => setNotBack(true)}>{t("ddw.cf.notBack")}</Button>
        <Button type="button" variant="primary" size="sm" disabled={answer.isPending} onClick={() => setAsking(true)}>{t("ddw.cf.haveBack")}</Button>
      </div>
      {notBack && (
        <div className="space-y-2">
          <label htmlFor={`${id}-note`} className="block text-ds-11 font-medium">{t("ddw.cf.whatHappened")}</label>
          <Textarea id={`${id}-note`} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={input} />
          <Button type="button" variant="outline" size="sm" disabled={answer.isPending || !note.trim()} onClick={() => answer.mutate(false)}>{t("ddw.cf.sendLH")}</Button>
        </div>
      )}
      {failed && <p role="alert" className="text-ds-13 text-destructive-ink">{failed}</p>}
      <ConfirmSheet open={asking} title={t("ddw.cf.haveBackQ")} confirmLabel={t("ddw.cf.haveBack")} pending={answer.isPending} onConfirm={() => answer.mutate(true)} onClose={() => setAsking(false)} testId="delivery-return-back">
        {sellerBackOutcome(v)}
      </ConfirmSheet>
    </div>
  );
}

/**
 * DEC-202 (fix queue 12-03 Q1-07): what "I have it back" does, as declutter_delivery_return_finish decides it. Nobody's
 * fault or the buyer's refund cancels the sale; the buyer's "another Helpr" keeps it going; no choice yet means the
 * buyer still chooses. helpr_task_view gives the seller stuck_choice from 20261203175650.
 */
export function sellerBackOutcome(v: Pick<TaskView, "stuck_fault" | "stuck_choice">): string {
  if (v.stuck_fault === "none" || v.stuck_choice === "refund") return t("ddv.cf.backCancelled");
  if (v.stuck_choice === "repost") return t("ddv.cf.backReposted");
  return t("ddv.cf.backBuyerChooses");
}
