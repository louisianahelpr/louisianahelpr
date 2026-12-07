/**
 * The gift card form's personal note: a real label, the character count and the box (moved unchanged out of
 * GiftCard.tsx, 2026-12-03, to keep that page under the 600-line component threshold). The page passes its <label>
 * and the occasion's placeholder, both already in the reader's language.
 */
import type { ReactNode } from "react";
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
  /** The page's own <label htmlFor="gift-note">, in the reader's language. */
  label: ReactNode;
  placeholder: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        {label}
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
        className="rounded-ds-sm bg-background/60 border-border/60 font-sans text-ds-13 leading-relaxed placeholder:italic placeholder:text-muted-foreground/70"
      />
    </div>
  );
}
