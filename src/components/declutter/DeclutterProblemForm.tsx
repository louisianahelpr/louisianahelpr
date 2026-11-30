/**
 * The "Report a problem" form on a Declutter order card (buyer or seller). Moved out of DeclutterHandoverViews.tsx
 * unchanged (component size limit, lead 10-31).
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { reportProblem, setProblemWants, type ProblemReason, type ProblemWants } from "@/lib/declutter/handover";
import { invalidate } from "./paidOrders";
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

const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";

/**
 * F360a (owner 11-11 ~2:10 PM): the buyer says what would make it right, for an item problem (a no-show, a delivery
 * that never came or a safety report has no swap). Saved on the report and shown to the seller; the refund rules and
 * amounts do not change (Louisiana Helpr still decides). Not required: a report never waits on it.
 */
const PROBLEM_WANTS: readonly (readonly [ProblemWants, string])[] = [["refund", "Refund me"], ["swap_fix", "Swap / fix it"]];
const WANTS_REASONS: readonly ProblemReason[] = ["damaged", "not_as_described", "other"];

/** `trigger={false}`: the caller has its own "Report a problem" button (seller delivery), so this one shows only the open form (#51). */
/** `triggerLabel`: owner 11-11 (F382), after a seller says no to a refund the same report reads "Ask Louisiana Helpr to look". */
export function ProblemForm({ orderId, side, stage, open: openProp, onOpenChange, trigger = true, triggerLabel = "Report a problem", quiet = false }: { orderId: string; side: "buyer" | "seller"; stage: ProblemStage; open?: boolean; onOpenChange?: (open: boolean) => void; trigger?: boolean; triggerLabel?: string; /** Polish audit 11-27 #12: the trigger is a 14px text button in the seller card's secondary row. */ quiet?: boolean }) {
  const qc = useQueryClient();
  const [openState, setOpenState] = useState(false);
  // Controlled from the order card when "Something's not right" opens it (board 159).
  const open = openProp ?? openState;
  const setOpen = onOpenChange ?? setOpenState;
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open && openProp) formRef.current?.scrollIntoView?.({ block: "center" }); }, [open, openProp]);
  const reasons = PROBLEM_REASONS[side][stage];
  const [picked, setReason] = useState<ProblemReason | null>(null);
  // Q2627 (seller) and audit 11-10 F387 (buyer): nothing is preselected, so a rushed tap never sends the wrong reason.
  const reason: ProblemReason | null = picked && reasons.some(([r]) => r === picked) ? picked : null;
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]); // D2-7: up to 3, uploaded on Send (once the server takes them)
  const [wantsPicked, setWants] = useState<ProblemWants | null>(null);
  const asksWants = side === "buyer" && !!reason && WANTS_REASONS.includes(reason);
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
      toast("Reported. Nobody is paid until we decide.");
      setOpen(false);
      setNote("");
      setPhotos([]);
      invalidate(qc, orderId);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (!open) return trigger ? <Button type="button" variant={quiet ? "link" : "outline"} size="sm" className={quiet ? "px-0 text-ds-14 font-semibold" : "text-sm font-semibold"} onClick={() => setOpen(true)}>{triggerLabel}</Button> : null;
  return (
    // basis-full: opened from the seller card's row of text buttons, the form takes the whole row.
    <div ref={formRef} className="w-full basis-full space-y-2 rounded-xl border border-border p-3">
      {/* F388: the floating "+ Sell" pill sat on the photos row next to Send; it steps aside while the form is open. */}
      <HideSectionCreateFab />
      {/* BUY-35: the shared pick-one list, as Jobs' dispute and Declutter's refund use. */}
      <p className="text-xs font-medium" aria-hidden="true">What went wrong?</p>
      <RadioCardList label="What went wrong?" value={reason ?? ""} onChange={(r) => setReason(r as ProblemReason)}
        options={reasons.map(([r, words]) => ({ value: r, label: words }))} />
      {reason === "safety" && <SafetyHelp orderId={orderId} />}
      {asksWants && (<>
        <p className="text-xs font-medium" aria-hidden="true">What would make it right?</p>
        <RadioCardList label="What would make it right?" value={wants ?? ""} onChange={(w) => setWants(w as ProblemWants)}
          options={PROBLEM_WANTS.map(([w, words]) => ({ value: w, label: words }))} />
      </>)}
      <label htmlFor={`dcl-note-${orderId}`} className="block text-xs font-medium">Tell us what happened</label>
      <Textarea id={`dcl-note-${orderId}`} className={input} maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="What's wrong, and what would make it right?" />
      {/* BUY-35: one letter isn't a report; the same floor as Jobs' dispute (and said, so Send isn't dark for no reason). */}
      {note.trim().length > 0 && note.trim().length < DISPUTE_DETAILS_MIN && (
        <p className="text-ds-12 text-muted-foreground" data-problem-note-short="">{DISPUTE_DETAILS_MIN - note.trim().length} more characters, please, so we can help.</p>
      )}
      {!reason && <p className="text-ds-12 text-muted-foreground" data-problem-pick="">Pick what went wrong.</p>}
      {PROBLEM_FORM_PHOTOS_READY && <ProblemPhotoPicker files={photos} onChange={setPhotos} disabled={send.isPending} />}
      {/* Audit 11-10 F387: what Send does, in the toast's own words (onSuccess). */}
      <p className="text-ds-12 text-muted-foreground" data-problem-after="">Once you send it, nobody is paid until we look at it and decide.</p>
      {/* F388: one main button; "Not now" is the quiet way out, not a second button the same size. */}
      <div className="flex flex-col items-start gap-1">
        <Button type="button" variant="primary" size="sm" className="w-full text-sm font-semibold sm:w-auto" disabled={send.isPending || !reason || note.trim().length < DISPUTE_DETAILS_MIN} onClick={() => send.mutate()}>Send</Button>
        <Button type="button" variant="link" size="sm" className="px-0 text-sm font-semibold" onClick={() => setOpen(false)}>Not now</Button>
      </div>
    </div>
  );
}
