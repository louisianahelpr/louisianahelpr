/**
 * DEC-492 (deep audit 12-03): the Terms promise "You can appeal each strike once, with a note and, if you like, a photo.
 * An admin removes or keeps it." Each strike reason (StrikeReasons: the Selling and Buying strike line and the account's
 * Warnings tab) has an Appeal button until it is appealed, then "Appeal sent"; a kept appeal says so. The sheet takes a
 * note (10 to 1,000 characters) and one optional photo; the server (declutter_appeal_strike) checks it is the member's
 * own active strike, keeps one appeal per strike and tells every admin.
 */
import { useEffect, useId, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Camera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AddPhotoTile } from "@/components/ui/AddPhotoTile";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { APPEAL_NOTE_MAX, appealNoteOk, appealStrike } from "@/lib/declutter/strikeAppeals";
import type { StrikeReasonRow } from "@/lib/declutter/strikes";
import { FallbackImg } from "./FallbackImg";
import { focusSheetItself } from "./focusSheetItself";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";

/** Where one strike's appeal stands, beside its reason: the button, "Appeal sent", or the kept answer. */
export function StrikeAppealControl({ row, reasonWords }: { row: StrikeReasonRow; reasonWords: string }) {
  const [open, setOpen] = useState(false);
  if (!row.id) return null;
  if (row.appeal_decision === "kept") return <span className="text-muted-foreground" data-strike-appeal-kept="">{t("dsl.strike.appealKept")}</span>;
  if (row.appealed_at) return <span className="font-semibold" data-strike-appeal-sent="">{t("dsl.strike.appealSent")}</span>;
  return (
    <>
      <Button type="button" variant="link" size="sm" className="h-auto px-0 py-0 text-ds-13 font-semibold underline underline-offset-2 text-[color:inherit]"
        aria-label={t("dsl.strike.appealAria", { reason: reasonWords })} onClick={() => setOpen(true)} data-strike-appeal-button="">
        {t("dsl.strike.appeal")}
      </Button>
      <StrikeAppealSheet strikeId={row.id} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function StrikeAppealSheet({ strikeId, open, onClose }: { strikeId: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const webDesktop = useIsWebDesktop();
  const noteId = useId();
  const photoId = useId();
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const send = useMutation({
    mutationFn: () => appealStrike(strikeId, note, photo),
    onSuccess: () => {
      setFailed(null);
      onClose();
      void qc.invalidateQueries({ queryKey: ["declutter", "strikes"] });
    },
    // In the sheet, beside the button, so it is read before trying again.
    onError: (err) => setFailed(declutterErrorMessage(err)),
  });
  const onOpenChange = (o: boolean) => { if (!o && !send.isPending) onClose(); };
  useCloseOnBack(open, () => onOpenChange(false));
  const ok = appealNoteOk(note);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page max-h-[90dvh] overflow-y-auto ${webDesktop ? "sm:max-w-[440px]" : ""}`} data-strike-appeal-sheet="">
        <SheetHero title={t("dsl.strike.appealTitle")} />
        <p className="mt-2 text-ds-14 text-foreground">{t("dsl.strike.appealBody")}</p>
        <div className="mt-3 space-y-2">
          <label htmlFor={noteId} className="block text-ds-13 font-semibold">{t("dsl.strike.appealNote")}</label>
          <Textarea id={noteId} rows={4} maxLength={APPEAL_NOTE_MAX} value={note} disabled={send.isPending}
            onChange={(e) => setNote(e.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15" />
          {!ok && <p className="text-ds-12 text-muted-foreground" data-strike-appeal-why="">{t("dsl.strike.appealNoteShort")}</p>}
          <HiddenFileInput id={photoId} accept="image/*" tabIndex={-1} disabled={send.isPending}
            onChange={(e) => { const f = e.target.files?.[0]; if (f && f.type.startsWith("image/")) setPhoto(f); e.target.value = ""; }} />
          {preview ? (
            <div className="relative h-20 w-20">
              <FallbackImg src={preview} alt={t("dsl.strike.appealPhotoAlt")} className="h-full w-full rounded-xl bg-photo-empty object-cover" />
              <Button type="button" variant="ghost" size="iconCompact" aria-label={t("dsl.strike.appealPhotoRemove")} disabled={send.isPending}
                className="absolute -right-2 -top-2 [&_svg]:size-4" onClick={() => setPhoto(null)}>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow" aria-hidden>
                  <X className="h-4 w-4" />
                </span>
              </Button>
            </div>
          ) : (
            <AddPhotoTile disabled={send.isPending} onClick={() => document.getElementById(photoId)?.click()}
              className="w-auto gap-1 px-3 text-ds-12 font-semibold text-[hsl(var(--bark))] dark:text-foreground">
              <Camera className="h-5 w-5" aria-hidden />
              {t("dsl.strike.appealPhoto")}
            </AddPhotoTile>
          )}
          {failed && <p role="alert" className="text-ds-13 text-destructive-ink">{failed}</p>}
        </div>
        <SheetFooter className="mt-4">
          <SheetSecondaryAction onClick={onClose} disabled={send.isPending}>{t("dsl.strike.appealCancel")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={() => send.mutate()} disabled={send.isPending || !ok} data-strike-appeal-send="">{t("dsl.strike.appealSend")}</SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
