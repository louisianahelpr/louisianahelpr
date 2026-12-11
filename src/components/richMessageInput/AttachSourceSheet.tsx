import { type RefObject } from "react";
import { Camera, Image as ImageIcon, FilePlus2, MapPin, AudioLines } from "lucide-react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { MESSAGE_ATTACHMENT_MAX_BYTES } from "@/lib/messageAttachments";
import { ListRow } from "@/components/ui/ListRow";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";

interface AttachSourceSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPickCamera: () => void;
  onPickLibrary: () => void;
  onPickFiles: () => void;
  /** Share current location — moved here when the composer collapsed to "+". */
  onShareLocation: () => void;
  /** Start a voice note — likewise moved in from the composer row. */
  onRecordVoiceNote: () => void;
  voiceNoteDisabled?: boolean;
  /** Job quick-replies, shown above the send-something actions. */
  quickReplies?: React.ReactNode;
  /**
   * The composer's "+" button that opens this panel — see FilterSheet.tsx
   * for the `virtualRef` pattern this follows. RichMessageInput owns the
   * button; this panel is anchored against it via Radix Popper's
   * `virtualRef` rather than a `<PopoverTrigger>` subtree, same reasoning
   * as FilterSheet's anchorRef.
   */
  anchorRef: RefObject<HTMLElement | null>;
}

/**
 * Quick-attach bottom sheet — three explicit sources (Camera, Library,
 * Files). The user picks where the attachment comes from in one tap rather
 * than fighting an OS picker that may default to the wrong tab. iMessage
 * convention: a sheet with named source buttons, not a single "open" intent.
 */
export const AttachSourceSheet = ({
  open, onOpenChange, onPickCamera, onPickLibrary, onPickFiles,
  onShareLocation, onRecordVoiceNote, voiceNoteDisabled = false, quickReplies,
  anchorRef,
}: AttachSourceSheetProps) => {
  // Wrap each action so picking one closes the sheet — otherwise it stays
  // open behind the OS picker / permission prompt it just triggered.
  const pick = (fn: () => void) => () => { onOpenChange(false); fn(); };
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor virtualRef={anchorRef} />
      <PopoverContent
        align="start"
        side="top"
        sideOffset={8}
        collisionPadding={16}
        aria-label={t("msg.attach")}
        className="w-[300px] max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto overscroll-contain p-4 rounded-ds-lg"
        // The premium gradient fades to 74% alpha, and this panel floats over
        // the open thread: painted as the `background` shorthand (which also
        // resets the colour to transparent) the messages read straight through
        // the rows (Q237, measured 2026-10-17 at 375). The gradient now sits
        // over the opaque popover colour, so the tint stays and nothing shows
        // through. Guard: src/test/floatingPanelsAreOpaque.test.ts.
        style={{ backgroundColor: "hsl(var(--popover))", backgroundImage: "var(--surface-premium)" }}
        // The "+" button is OUTSIDE the popover subtree, so Radix counts a
        // click on it as an outside-dismiss — which would close the panel
        // and then let the button's own onClick toggle it straight back
        // open. Let the button keep sole ownership of the toggle, same
        // guard FilterSheet uses for the Filters button.
        onInteractOutside={(e) => {
          const target = e.target as Node | null;
          if (target && anchorRef.current?.contains(target)) e.preventDefault();
        }}
      >
        {/* iOS "+" menu shape: one uniform vertical list, each row a circular
            icon and a label. No headline — iMessage's sheet doesn't ask a
            question, it just lists what you can attach.

            The previous version was a serif "What are you sending?" over a
            three-up tile grid and then a two-up row, so five actions of equal
            standing were drawn three different ways and the eye had to learn
            two layouts to read one menu. */}
        {quickReplies && (
          <div className="pt-1 pb-3">
            <div onClick={() => onOpenChange(false)}>{quickReplies}</div>
          </div>
        )}
        <div
          className="rounded-ds-md overflow-hidden"
          style={{ background: "var(--surface-premium)", border: "0.5px solid hsl(var(--olivewood) / 0.14)" }}
        >
          {([
            { key: "camera", label: t("msg.att.camera"), Icon: Camera, onPick: onPickCamera, tint: "bark" },
            { key: "library", label: t("msg.att.library"), Icon: ImageIcon, onPick: onPickLibrary, tint: "sienna" },
            { key: "files", label: t("msg.att.files"), Icon: FilePlus2, onPick: onPickFiles, tint: "sienna" },
            { key: "location", label: t("msg.att.location"), Icon: MapPin, onPick: onShareLocation, tint: "bark" },
            { key: "voice", label: t("msg.att.voice"), Icon: AudioLines, onPick: onRecordVoiceNote, tint: "bark", disabled: voiceNoteDisabled },
          ] as const).map((row, i) => {
            const tintFg = row.tint === "bark" ? "hsl(var(--bark))" : "hsl(var(--burnt-sienna))";
            const tintBg = row.tint === "bark" ? "hsl(var(--bark) / 0.10)" : "hsl(var(--burnt-sienna) / 0.14)";
            return (
              // The shared grouped-list row (ListRow flush, Q2709 11-05): its tint, inset ring and padding; the menu keeps
              // its 56px rows and its own hairline dividers.
              <ListRow
                key={row.key}
                variant="flush"
                onClick={pick(row.onPick)}
                disabled={"disabled" in row ? row.disabled : false}
                // Voice note records and sends an audio CLIP as its own
                // attachment — distinct from the composer's mic "Dictate"
                // button, which transcribes speech INTO the text draft and
                // sends nothing until you tap Send (see the fuller note on
                // that button in RichMessageInput.tsx). One-line hint here
                // since this menu is the more likely place to wonder "wait,
                // isn't there already a mic icon?"
                title={row.key === "voice" ? t("msg.att.voiceHint") : undefined}
                className="min-h-[56px] py-0 disabled:opacity-40 disabled:pointer-events-none"
                style={i > 0 ? { borderTop: "0.5px solid hsl(var(--olivewood) / 0.12)" } : undefined}
              >
                <span
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: tintBg, border: `1px solid ${tintFg}38` }}
                >
                  <row.Icon className="w-4 h-4" style={{ color: tintFg }} />
                </span>
                <span className="font-sans text-ds-14 font-medium" style={{ color: "hsl(var(--ink-deep))" }}>
                  {row.label}
                </span>
              </ListRow>
            );
          })}
        </div>
        {/* Scoped to the file rows. This read "Up to 5MB · photos and PDFs
            only." under a list that also offers Location and Voice note — a
            footer that says "only" while two of the five rows above it are
            neither is a menu contradicting itself. The limit belongs to the
            three file pickers, so name them. */}
        <p
          className="mt-3 font-sans text-ds-12 leading-relaxed text-center"
          style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        >
          {t("msg.att.limit", { mb: Math.round(MESSAGE_ATTACHMENT_MAX_BYTES / 1024 / 1024) })}
        </p>
      </PopoverContent>
    </Popover>
  );
};
