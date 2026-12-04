/**
 * The gift card form's personal note: a real label, the character count and the box (moved unchanged out of
 * GiftCard.tsx, 2026-12-03, to keep that page under the 600-line component threshold). The page passes the label
 * and the occasion's placeholder already in the reader's language.
 */
import { Textarea } from "@/components/ui/textarea";
import { MAX_NOTE_LENGTH } from "./constants";

export function GiftNoteField({
  note,
  setNote,
  label,
  placeholder,
}: {
  note: string;
  setNote: (note: string) => void;
  label: string;
  placeholder: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        {/* A real <label>, not an aria-label. The aria-label read
            "Personal note (optional)" while the visible text read
            "Personal note — optional": an accessible name that does
            not contain its own visible label is a WCAG 2.5.3 failure,
            and voice control ("click Personal note — optional")
            misses it. Associating the visible text is both correct
            and one fewer string to keep in sync. */}
        <label
          htmlFor="gift-note"
          className="font-sans text-ds-14 font-semibold"
          style={{ color: "hsl(var(--ink-deep))" }}
        >
          {label}
        </label>
        <span
          className="font-sans tabular-nums text-ds-11"
          style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        >
          {note.length}/{MAX_NOTE_LENGTH}
        </span>
      </div>
      <Textarea
        id="gift-note"
        value={note}
        onChange={(e) => setNote(e.target.value.slice(0, MAX_NOTE_LENGTH))}
        placeholder={placeholder}
        rows={2}
        maxLength={MAX_NOTE_LENGTH}
        className="rounded-ds-sm bg-background/60 border-border/60 font-sans text-ds-13 leading-relaxed"
      />
    </div>
  );
}
