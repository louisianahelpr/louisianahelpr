/**
 * Boards 159 + 160: the handover moments as sheets, never a browser confirm().
 *  - PutItOutSheet (159, seller, porch): the photo is checked before it is
 *    sent; "Send photo · it's out" is the handover.
 *  - GotItSheet (159, buyer): what tapping "I got it" does (final, the seller
 *    is paid), the porch photo when there is one, and "Something's not
 *    right" first.
 *  - PickedUpSheet (seller, door pickup): what "Picked up" does.
 *  - NoShowSheet (160): what reporting a no-show really does, from
 *    declutter_report_no_show (owner 10-30): the buyer reporting the seller gives
 *    the seller 24 hours to answer, then a refund and a strike; the seller reporting
 *    the buyer gives the buyer one new booking inside the 7-day pickup
 *    deadline, and a second miss cancels the sale with the item price
 *    refunded (not the buyer's fee) and a strike. The seller does not choose.
 * Board 159's "Where exactly?" note (Q2266, migration 20261021023158): optional, sent with the photo, shown
 * to the buyer under it (the buyer reads it only on a paid order). Names, never pronouns.
 */
import { PorchNoPhotoFinish } from "./PorchNoPhotoFinish";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { orderClock } from "@/lib/declutter/timeLeft";
import { useQuery } from "@tanstack/react-query";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHero,
  SheetPrimaryAction,
  SheetSecondaryAction,
} from "@/components/ui/sheet";
import { fetchMyHandover, handoverPhotoUrl } from "@/lib/declutter/handover";
import { safeBlobUrl } from "@/lib/safeBlobUrl";
import { focusSheetItself } from "./focusSheetItself";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// FTU-0832: Central, like the rest of the order card.
const time = orderClock;

/** Money and finality notes wear the money tint with ink text (lead, board 65). */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl px-3 py-2 text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-sheet-note="">
      {children}
    </p>
  );
}


/**
 * Audit 12-1 #6: these sheets in the reader's language. `who` is a first name, or the English role word
 * useOrderOtherPerson falls back to ("the seller" / "the buyer"), said here in the reader's words.
 */
function whoWords(who: string): string {
  return who === "the seller" ? t("dhs.theSeller") : who === "the buyer" ? t("dhs.theBuyer") : who;
}
function WhoWords(who: string): string {
  return who === "the seller" ? t("dhs.TheSeller") : who === "the buyer" ? t("dhs.TheBuyer") : who;
}

export function PutItOutSheet({
  file,
  who,
  pending,
  onSend,
  onRetake,
  onClose,
}: {
  /** The photo just taken; null closes the sheet. */
  file: File | null;
  /** The buyer's first name, or "the buyer". */
  who: string;
  pending: boolean;
  onSend: (file: File, note: string) => void;
  onRetake: () => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  // The preview may only ever be the blob: URL made for the File just picked (safeBlobUrl says why, unit-tested).
  const preview = safeBlobUrl(url);
  return (
    <Sheet open={!!file} onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-put-it-out="">
        <SheetHero title={t("dhs.putOut")} />
        <p className="text-ds-14">{t("dhs.putOutBody", { who: whoWords(who) })}</p>
        {/* Only a local blob: preview is drawn. safeBlobUrl holds the reasoning; the inline startsWith stays on the
            <img> because that is the barrier CodeQL js/xss-through-dom recognises (the PhotoProof pattern). */}
        {preview && preview.startsWith("blob:") && (
          <div className="mt-3 aspect-[4/3] w-full overflow-hidden rounded-2xl bg-photo-empty">
            <img src={preview} alt={t("dhs.porchAlt")} className="h-full w-full object-cover" />
          </div>
        )}
        <label htmlFor="porch-note" className="mt-3 block text-ds-15 font-semibold">
          {t("dhs.whereExactly")} <span className="font-normal text-muted-foreground">{t("dhs.optional")}</span>
        </label>
        <Input
          id="porch-note"
          className="mt-1 w-full min-w-0"
          maxLength={200}
          value={note}
          placeholder={t("dhs.wherePlaceholder")}
          onChange={(e) => setNote(e.target.value)}
        />
        <p className="mt-2 text-ds-13 text-muted-foreground">{t("dhs.seesPhoto", { Who: WhoWords(who) })}</p>
        <SheetFooter>
          <SheetSecondaryAction onClick={onRetake} disabled={pending}>{wl("dhs.retake", "Retake")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={() => file && onSend(file, note.trim())} disabled={pending || !file}>
            {pending ? t("dhs.sending") : t("dhs.sendOut")}
          </SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/**
 * BUY-5 (buying audit 10-30 #5): the buyer's porch pickup photo uploaded the moment it was chosen and finished the
 * sale, with no preview, retake or confirm (the seller's porch photo and "I got it" both ask). It now shows here first.
 */
export function PickedUpPhotoSheet({ file, who, free, pending, onSend, onRetake, onClose }: {
  /** The photo just taken; null closes the sheet. */
  file: File | null;
  /** The seller's first name, or "the seller". */
  who: string;
  free: boolean;
  pending: boolean;
  onSend: (file: File) => void;
  onRetake: () => void;
  onClose: () => void;
}) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const shown = safeBlobUrl(url);
  return (
    <Sheet open={!!file} onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-picked-up-photo="">
        <SheetHero title={t("dhs.pickedUpQ")} />
        {shown && shown.startsWith("blob:") && (
          <div className="mt-3 aspect-[4/3] w-full overflow-hidden rounded-2xl bg-photo-empty">
            <img src={shown} alt={t("dhs.pickupAlt")} className="h-full w-full object-cover" />
          </div>
        )}
        <Note>{free ? t("dhs.photoTellsFree", { who: whoWords(who), Who: WhoWords(who) }) : t("dhs.photoTells", { who: whoWords(who), Who: WhoWords(who) })}</Note>
        <SheetFooter>
          <SheetSecondaryAction onClick={onRetake} disabled={pending}>{wl("dhs.retake", "Retake")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={() => file && onSend(file)} disabled={pending || !file}>
            {pending ? t("dhs.sending") : t("dhs.sendHave")}
          </SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** The seller's porch photo, read the same way PorchOutPhoto reads it (one cache). */
function PorchPhotoThumb({ orderId }: { orderId: string }) {
  const h = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId) });
  const path = h.data?.set_out_photo_path ?? null;
  const url = useQuery({
    queryKey: ["declutter", "handover-photo", path],
    queryFn: () => handoverPhotoUrl(path!),
    enabled: !!path,
    staleTime: 5 * 60_000,
  });
  if (!path || !h.data?.set_out_at) return null;
  return (
    <figure className="mt-3 space-y-1.5" data-got-it-photo="">
      <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl bg-photo-empty">
        {url.data && <img src={url.data} alt={wl("ho.porchPhotoAlt", "Where the item was left")} className="h-full w-full object-cover" />}
      </div>
      <figcaption className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">
        {wl("dhs.porchPhotoFrom", `The porch photo from ${time(h.data.set_out_at)}`, { when: time(h.data.set_out_at) })}{h.data.set_out_note ? ` · "${h.data.set_out_note}"` : ""}
      </figcaption>
    </figure>
  );
}

/**
 * BUY-17 (buying audit 10-30 #17): on the pickup day "I got it" opens before the seller's porch photo (A1-C2 keeps the
 * day), so a slip would finish the sale on an item nobody put out. Before the photo, the sheet says so first.
 */
function PorchNoPhotoYet({ orderId, who }: { orderId: string; who: string }) {
  const h = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId) });
  if (!h.data || h.data.set_out_at) return null;
  return (
    <p role="note" className="mt-3 text-ds-14 text-foreground" data-got-it-no-porch-photo="">
      {t("dhs.noPorchPhoto", { Who: WhoWords(who) })}
    </p>
  );
}

export function GotItSheet({
  open,
  onOpenChange,
  orderId,
  porch,
  free = false,
  who,
  pending,
  onConfirm,
  onProblem,
  photo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  porch: boolean;
  /** FTU-1146: a porch buyer's optional pickup photo (GotItPickupPhoto), sent in place of the plain confirm. */
  photo?: ReactNode;
  /** #6: a free claim: no refund window, nobody is paid. */
  free?: boolean;
  /** The seller's first name, or "the seller". */
  who: string;
  pending: boolean;
  onConfirm: () => void;
  onProblem: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!pending) onOpenChange(o); }}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-got-it-sheet="">
        <SheetHero title={t("dhs.haveIt")} />
        {porch && <PorchPhotoThumb orderId={orderId} />}
        {porch && <PorchNoPhotoYet orderId={orderId} who={who} />}
        <div className="mt-3">
          <Note>{free ? t("dhs.gotItFree2") : t("dhs.gotItPaid", { who: whoWords(who), Who: WhoWords(who) })}</Note>
          {/* FTU-1148 (fix queue 12-03): this button asks Louisiana Helpr to look (a problem report), not the seller for a
              refund, so it says what it is for and what happens. */}
          {!free && <p className="mt-2 text-ds-13 text-muted-foreground" data-got-it-we-look="">{t("dhs.weLookTap")}</p>}
        </div>
        {photo}
        <SheetFooter>
          <SheetSecondaryAction onClick={onProblem} disabled={pending}>{t("dhs.wrongWithIt")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={onConfirm} disabled={pending}>{t("dhs.gotIt")}</SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function PickedUpSheet({
  open,
  onOpenChange,
  who,
  free = false,
  pending,
  onConfirm,
  label: labelIn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The buyer's first name, or "the buyer". */
  who: string;
  /** #6: a free claim: no refund window, no payout. */
  free?: boolean;
  pending: boolean;
  onConfirm: () => void;
  /** Q2632: "Handed over" at a safe meeting spot; "Picked up" at the door. */
  label?: string;
}) {
  useLanguage();
  const label = labelIn ?? t("dhs.pickedUp");
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!pending) onOpenChange(o); }}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} data-picked-up-sheet="">
        <SheetHero title={t("dhs.didTake", { who: whoWords(who) })} />
        <Note>{free ? t("dhs.tapOnceFree", { label, who: whoWords(who) }) : t("dhs.weAskBuyer")}</Note>
        <SheetFooter>
          <SheetSecondaryAction onClick={() => onOpenChange(false)} disabled={pending}>{t("dhs.notYet")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={onConfirm} disabled={pending}>{label}</SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function NoShowSheet({
  open,
  onOpenChange,
  side,
  who,
  pending,
  onConfirm,
  free = false,
  porch = false,
  moved = false,
}: {
  /** The seller moved this porch pickup: if it had been out before, our team looks first, whoever answers. */
  moved?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side: "buyer" | "seller";
  /** FTU-1146: a porch buyer; nobody meets on a porch pickup, so the title asks about the porch. */
  porch?: boolean;
  /** The other person's first name, or their role. */
  who: string;
  /** A free item: nothing was paid, so no money words (deep audit part 2, B2-2). */
  free?: boolean;
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!pending) onOpenChange(o); }}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-no-show-sheet="">
        <SheetHero title={side === "seller" ? t("dhs.didntPickUp", { Who: WhoWords(who) }) : porch ? t("dhs.nothingOnPorch") : t("dhs.didntShow", { Who: WhoWords(who) })} />
        {side === "seller" ? (
          <ul className="space-y-2 text-ds-14" data-no-show-rules="seller">
            <li>{t("dhs.ns.firstMiss", { who: whoWords(who) })}</li>
            <li>{free ? t("dhs.ns.secondFree") : t("dhs.ns.secondPaid", { Who: WhoWords(who) })}</li>
            <li className="text-ds-13 text-muted-foreground">{free ? t("dhs.ns.againstTakerFree") : t("dhs.ns.againstBuyer")}</li>
          </ul>
        ) : (
          <ul className="space-y-2 text-ds-14" data-no-show-rules="buyer">
            <li>{t("dhs.ns.weTell", { who: whoWords(who), Who: WhoWords(who) })}</li>
            <li>{free ? t("dhs.ns.ifNotFree") : t("dhs.ns.ifNotPaid")}</li>
            {/* Audit 12-1 #152 (Low): the "we" voice the rest of the problem copy uses (#34), not "Louisiana Helpr looks". */}
            <li>{free ? t("dhs.ns.bothSidesFree") : t("dhs.ns.bothSidesPaid")}</li>
            {moved && <li data-no-show-moved="">{t("dhs.ns.moved")}</li>}
            <li className="text-ds-13 text-muted-foreground">{t("dhs.ns.againstSeller")}</li>
          </ul>
        )}
        <SheetFooter>
          <SheetSecondaryAction onClick={() => onOpenChange(false)} disabled={pending}>{t("dhs.notNow")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={onConfirm} disabled={pending}>{t("dhs.reportIt")}</SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/**
 * BUY-17 (owner 11-03): a porch buyer's "I got it" before the seller's porch photo, greyed out with its reason
 * (porch_photo_not_in on the server). "Report a problem" stays below, outside HandoverPanel. DBU-09 (owner 12-29): once
 * the booked pickup has started they can say "I have it" with no photo (20261230002531).
 * Moved out of DeclutterHandoverViews.tsx unchanged (componentSizeRatchet: that view stays at 600 lines).
 */
export function GotItWaitsForPorchPhoto({ orderId, canFinish = false, free = false }: { orderId: string; /** DBU-09: the booked pickup has started and there is no photo. */ canFinish?: boolean; free?: boolean }) {
  if (canFinish) return <PorchNoPhotoFinish orderId={orderId} side="buyer" free={free} />;
  return (
    <div className="space-y-1">
      <Button type="button" size="sm" className="rounded-full" disabled aria-describedby={`dcl-got-it-wait-${orderId}`}>{t("dhs.gotIt")}</Button>
      <p id={`dcl-got-it-wait-${orderId}`} className="text-ds-13 text-muted-foreground" data-got-it-wait="">{t("dhs.waitPorchPhoto")}</p>
    </div>
  );
}
