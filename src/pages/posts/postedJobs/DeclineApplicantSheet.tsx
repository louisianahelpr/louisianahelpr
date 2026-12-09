import { ReasonRow } from "@/components/ui/ReasonRow";
import { formatName } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHero,
  SheetPrimaryAction,
  SheetSecondaryAction,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { hapticError, hapticLight } from "@/lib/haptics";
import { useState } from "react";
import { capitalizeFirst, firstNameOr } from "@/lib/firstNameOr";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { scanMessage, type DetectedViolation } from "@/lib/messageScanner";
import { ViolationDialog } from "@/components/richMessageInput/ViolationDialog";
import { type EnrichedApplication } from "../../../components/job-card/activityConstants";

const DECLINE_NOTE_MAX = 200;
const DECLINE_REASONS = ["Found someone else", "Job is on hold", "Not the right fit"] as const;
/** wordInLang returns the English as given for an English reader, so the {name} slots are filled here for both. */
const wv = (key: string, english: string, vars: Record<string, string>) =>
  wl(key, english, vars).replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
/** The chip's words on screen (FTU-0246); the English value is what the notice carries, as before. */
const REASON_KEY: Record<(typeof DECLINE_REASONS)[number], string> = {
  "Found someone else": "jp.decline.rFound",
  "Job is on hold": "jp.decline.rHold",
  "Not the right fit": "jp.decline.rFit",
};

interface DeclineApplicantSheetProps {
  declineTarget: EnrichedApplication | null;
  declineNote: string;
  setDeclineNote: (note: string) => void;
  declineReason: string | null;
  setDeclineReason: (reason: string | null) => void;
  declineSending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** Decline confirmation sheet — collects an optional reason + note
    before calling onDeclineApplication. Keeps the UX low-friction:
    no note is required; the poster can just tap "Confirm decline". */
export function DeclineApplicantSheet({
  declineTarget,
  declineNote,
  setDeclineNote,
  declineReason,
  setDeclineReason,
  declineSending,
  onClose,
  onConfirm,
}: DeclineApplicantSheetProps) {
  // JOB-133: the server blanks the WHOLE decline_reason (chip included) when the note carries a phone number or
  // email, and nobody was told. Same scanner and dialog as the Apply sheet: the note is checked before it goes.
  const [violations, setViolations] = useState<DetectedViolation[] | null>(null);
  const confirm = () => {
    const found = declineNote.trim() ? scanMessage(declineNote) : [];
    if (found.length > 0) {
      hapticError();
      setViolations(found);
      return;
    }
    onConfirm();
  };
  return (
    <>
    <ViolationDialog violations={violations} where="decline" onOpenChange={(o) => { if (!o) setViolations(null); }} />
    <Sheet
      open={!!declineTarget}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      {/* No `p-5`, no opaque `--parchment` background. `.glass-modal` is THE
          popup surface (0.95 alpha over a 40px blur) and this sheet was
          painting a fully opaque card over it, so it read as a different
          material from every dialog. The `pb-safe-nav` is also obsolete: this
          is a centred modal now, not a floor-anchored sheet. */}
      <SheetContent side="bottom">
        {declineTarget && (() => {
          const targetName = formatName(declineTarget.profiles?.full_name, wl("jp.decline.thisApplicant", "this applicant"));
          const first = firstNameOr(declineTarget.profiles?.full_name, wl("jp.decline.theHelpr", "the Helpr"));
          return (
            <div className="space-y-3.5">
              {/* Canonical sheet header. Was a hand-copied stack pinned at
                  1.1rem (one of four sheets that had each drifted to a different
                  title size); SheetHero is the single source of truth. */}
              {/* JOB-140 / FTU-0250: say who reads the reason and note, and that a decline is final. */}
              <SheetHero title={wv("jp.decline.title", "Decline {name}?", { name: targetName })} />
              <p className="font-sans text-ds-13 leading-snug" style={{ color: "hsl(var(--olivewood))" }} data-decline-notice="">
                {wv("jp.decline.sub", "{first} gets a notice that you passed. The reason and note below are sent as written. You can't undo a decline.", { first: capitalizeFirst(first) })}
              </p>

              {/* Quick-tap reason chips */}
              <div role="group" aria-label={wl("jp.decline.reasonAria", "Decline reason")}>
                <p
                  className="font-sans mb-2 text-ds-12"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                >
                  {wl("jp.decline.reasonLabel", "Choose a reason (optional)")}
                </p>
                {/* ONE COLUMN OF FULL-WIDTH ROWS — the app's single "pick a
                    reason" layout, shared with the report dialog and the
                    withdraw sheet. This was a `flex-wrap` chip rail, a third
                    vocabulary for the same job (the withdraw sheet used a
                    2-column grid, the report dialog a row list), and its
                    selected chip was a flat 10% bark tint — a flat selected
                    control, against the "selected controls are glossy" rule.
                    Selected rows now wear `btn-grad-primary` like every other
                    selected control in the app. */}
                <div className="space-y-1.5">
                  {DECLINE_REASONS.map((reason) => {
                    const active = declineReason === reason;
                    return (
                      <ReasonRow
                        key={reason}
                        pressed={active}
                        label={wl(REASON_KEY[reason], reason)}
                        onClick={() => {
                          hapticLight();
                          setDeclineReason(active ? null : reason);
                        }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Optional freetext note */}
              <div className="space-y-1">
                <label
                  htmlFor="decline-note"
                  className="text-ds-11 font-sans font-semibold uppercase tracking-[0.06em] text-muted-foreground block"
                >
                  {wv("jp.decline.noteLabel", "Note to {first} (optional)", { first })}
                </label>
                <Textarea
                  id="decline-note"
                  value={declineNote}
                  onChange={(e) => setDeclineNote(e.target.value.slice(0, DECLINE_NOTE_MAX))}
                  maxLength={DECLINE_NOTE_MAX}
                  rows={2}
                  className="rounded-ds-md bg-background/60 border-border/60 focus-visible:bg-background focus-visible:border-primary/40 font-sans text-ds-14 leading-relaxed resize-none"
                />
                <p
                  className="text-ds-11 text-right tabular-nums"
                  style={{
                    color: declineNote.length > DECLINE_NOTE_MAX - 20
                      ? "hsl(var(--burnt-sienna))"
                      : "hsl(var(--muted-foreground))",
                  }}
                >
                  {declineNote.length}/{DECLINE_NOTE_MAX}
                </p>
              </div>

              {/* THE SHARED POPUP FOOTER, not a hand-rolled `flex gap-2` row
                  of two `flex-1` buttons. And not a hand-written
                  `hsl(var(--olivewood))` fill either — that was a fourth
                  primary colour in the app. Declining an applicant is
                  reversible (the poster can invite someone else, or the same
                  person again), so it is the ordinary glossy primary. */}
              <SheetFooter>
                <SheetSecondaryAction disabled={declineSending} onClick={onClose}>
                  {wl("jp.decline.cancel", "Cancel")}
                </SheetSecondaryAction>
                <SheetPrimaryAction disabled={declineSending} onClick={confirm}>
                  {declineSending ? wl("jp.decline.sending", "Declining…") : wv("jp.decline.confirm", "Decline {first}", { first })}
                </SheetPrimaryAction>
              </SheetFooter>
            </div>
          );
        })()}
      </SheetContent>
    </Sheet>
    </>
  );
}
