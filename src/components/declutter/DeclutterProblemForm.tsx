/**
 * The "Report a problem" form on a Declutter order card (buyer or seller). Moved out of DeclutterHandoverViews.tsx
 * unchanged (component size limit, lead 10-31).
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { reportProblem, setProblemWants, type ProblemReason, type ProblemWants } from "@/lib/declutter/handover";
import { invalidate, invalidateProblemReads } from "./paidOrders";
import { ProblemPhotoPicker, uploadProblemPhotos } from "./DeclutterProblemPhotos";
import { PROBLEM_FORM_PHOTOS_READY } from "@/lib/declutter/problemPhotos";
import { PROBLEM_REASONS, type ProblemStage } from "./problemReasons";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { DISPUTE_DETAILS_MIN } from "@/components/disputeReasons";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { SafetyHelp } from "@/components/jobs/GetHelpNow";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import type { MsgKey } from "@/lib/i18n/en";

const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";

/**
 * F360a (owner 11-11 ~2:10 PM): the buyer says what would make it right, for an item problem (a no-show, a delivery
 * that never came or a safety report has no swap). Saved on the report and shown to the seller; the refund rules and
 * amounts do not change (Louisiana Helpr still decides). Not required: a report never waits on it.
 */
const PROBLEM_WANTS: readonly (readonly [ProblemWants, string])[] = [["refund", "Refund me"], ["swap_fix", "Swap / fix it"]];
/** Audit 12-1 #6: each reason and want in the reader's language (dpf.r.* / dpf.w.*; English is PROBLEM_REASONS' words). */
const reasonWords = (r: string) => t(`dpf.r.${r}` as MsgKey);
const wantWords = (w: string) => t(`dpf.w.${w}` as MsgKey);
const WANTS_REASONS: readonly ProblemReason[] = ["damaged", "not_as_described", "other"];
/** DEC-249: "The buyer didn't come" / "I didn't get it", the claim "They didn't show" already makes (with its 24 hours). */
const NO_SHOW_REASONS: readonly ProblemReason[] = ["no_show", "not_received"];

/** `trigger={false}`: the caller has its own "Report a problem" button (seller delivery), so this one shows only the open form (#51). */
/** `triggerLabel`: owner 11-11 (F382), after a seller says no to a refund the same report reads "Ask Louisiana Helpr to look". */
/** `noShow`: DEC-249 / FTU-0809, the card shows "They didn't show" ("show") or the porch buyer's "It wasn't put out" ("porch") right now, so the no-show reason is left out here and the form points to that button. */
/** `trade` (FTUD-45): a trade moves no money, so "Refund me" is never offered on one. */
export function ProblemForm({ orderId, side, stage, open: openProp, onOpenChange, trigger = true, triggerLabel, quiet = false, noShow, trade = false }: { orderId: string; side: "buyer" | "seller"; stage: ProblemStage; open?: boolean; onOpenChange?: (open: boolean) => void; trigger?: boolean; triggerLabel?: string; /** Polish audit 11-27 #12: the trigger is a 14px text button in the seller card's secondary row. */ quiet?: boolean; noShow?: "show" | "porch"; trade?: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const [openState, setOpenState] = useState(false);
  // Controlled from the order card when "Something's not right" opens it (board 159).
  const open = openProp ?? openState;
  const setOpen = onOpenChange ?? setOpenState;
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open && openProp) formRef.current?.scrollIntoView?.({ block: "center" }); }, [open, openProp]);
  const reasons = PROBLEM_REASONS[side][stage];
  const shown = noShow ? reasons.filter(([r]) => !NO_SHOW_REASONS.includes(r)) : reasons;
  const [picked, setReason] = useState<ProblemReason | null>(null);
  // Q2627 (seller) and audit 11-10 F387 (buyer): nothing is preselected, so a rushed tap never sends the wrong reason.
  const reason: ProblemReason | null = picked && shown.some(([r]) => r === picked) ? picked : null;
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]); // D2-7: up to 3, uploaded on Send (once the server takes them)
  const [wantsPicked, setWants] = useState<ProblemWants | null>(null);
  const asksWants = side === "buyer" && !trade && !!reason && WANTS_REASONS.includes(reason);
  const wants = asksWants ? wantsPicked : null;
  const send = useMutation({
    mutationFn: async () => {
      const id = await reportProblem(orderId, reason as ProblemReason, note.trim(), PROBLEM_FORM_PHOTOS_READY && photos.length ? await uploadProblemPhotos(orderId, photos) : []);
      if (!wants || !id) return;
      // The report is sent either way; a failed save of the choice is said, never swallowed.
      try { await setProblemWants(id, wants); } catch (err) { toast.error(declutterErrorMessage(err)); }
    },
    onSuccess: () => {
      // Audit 11-30 #34: the "we" voice the card uses ("Nobody is paid until we decide.").
      toast(t("dpf.reported"));
      setOpen(false);
      setNote("");
      setPhotos([]);
      invalidate(qc, orderId);
      // DEC-240: the card's own problem read (both sides, Take back) and the refund panel move with the report too.
      invalidateProblemReads(qc, orderId);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (!open) return trigger ? <Button type="button" variant={quiet ? "link" : "outline"} size="sm" className={quiet ? "px-0 text-ds-14 font-semibold" : "text-sm font-semibold"} onClick={() => setOpen(true)}>{triggerLabel ?? t("dpf.report")}</Button> : null;
  return (
    // basis-full: opened from the seller card's row of text buttons, the form takes the whole row.
    <div ref={formRef} className="w-full basis-full space-y-2 rounded-xl border border-border p-3">
      {/* F388: the floating "+ Sell" pill sat on the photos row next to Send; it steps aside while the form is open. */}
      <HideSectionCreateFab />
      {/* BUY-35: the shared pick-one list, as Jobs' dispute and Declutter's refund use. */}
      <p className="text-xs font-medium" aria-hidden="true">{t("dpf.whatWrong")}</p>
      <RadioCardList label={t("dpf.whatWrong")} value={reason ?? ""} onChange={(r) => setReason(r as ProblemReason)}
        options={shown.map(([r]) => ({ value: r, label: reasonWords(r) }))} />
      {noShow && <p className="text-ds-12 text-muted-foreground" data-problem-use-no-show="">{t(noShow === "porch" ? "dpf.useNotPutOut" : "dpf.useNoShow")}</p>}
      {reason === "safety" && <SafetyHelp orderId={orderId} />}
      {asksWants && (<>
        <p className="text-xs font-medium" aria-hidden="true">{t("dpf.makeRight")}</p>
        <RadioCardList label={t("dpf.makeRight")} value={wants ?? ""} onChange={(w) => setWants(w as ProblemWants)}
          options={PROBLEM_WANTS.map(([w]) => ({ value: w, label: wantWords(w) }))} />
      </>)}
      <label htmlFor={`dcl-note-${orderId}`} className="block text-xs font-medium">{t("dpf.tellUs")}</label>
      <Textarea id={`dcl-note-${orderId}`} className={input} maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder={t(side === "seller" ? "dpf.placeholder.seller" : "dpf.placeholder")} />
      {/* BUY-35: one letter isn't a report; the same floor as Jobs' dispute (and said, so Send isn't dark for no reason). */}
      {note.trim().length > 0 && note.trim().length < DISPUTE_DETAILS_MIN && (
        <p className="text-ds-12 text-muted-foreground" data-problem-note-short="">{t("dpf.more", { n: DISPUTE_DETAILS_MIN - note.trim().length })}</p>
      )}
      {!reason && <p className="text-ds-12 text-muted-foreground" data-problem-pick="">{t("dpf.pick")}</p>}
      {PROBLEM_FORM_PHOTOS_READY && <ProblemPhotoPicker files={photos} onChange={setPhotos} disabled={send.isPending} />}
      {/* Audit 11-10 F387: what Send does, in the toast's own words (onSuccess). */}
      <p className="text-ds-12 text-muted-foreground" data-problem-after="">{t("dpf.after")}</p>
      {/* F388: one main button; "Not now" is the quiet way out, not a second button the same size. */}
      <div className="flex flex-col items-start gap-1">
        <Button type="button" variant="primary" size="sm" className="w-full text-sm font-semibold sm:w-auto" disabled={send.isPending || !reason || note.trim().length < DISPUTE_DETAILS_MIN} onClick={() => send.mutate()}>{t(send.isPending ? "dpf.sending" : "dpf.send")}</Button>
        <Button type="button" variant="link" size="sm" className="px-0 text-sm font-semibold" onClick={() => setOpen(false)}>{t("dpf.notNow")}</Button>
      </div>
    </div>
  );
}
