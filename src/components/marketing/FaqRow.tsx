import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";
import { ListRow } from "@/components/ui/ListRow";

/**
 * Shared editorial FAQ row — hairline divider between rows, chevron rotates on
 * open, no glass panel. Extracted from HelpCenter so any other
 * marketing surface can reuse the same pattern verbatim.
 *
 * The parent is responsible for grouping rows inside its own container /
 * squircle box; this component only owns one row's border + button + body.
 */
const FaqRow = ({
  q,
  a,
  defaultOpen = false,
  id,
  links,
}: {
  q: string;
  /** FTU-1548: a blank line (\n\n) starts a new short paragraph, so a long answer is not one wall of text. */
  a: string;
  /** FTU-1548: the screens the answer names, drawn as text links under it. */
  links?: ReadonlyArray<{ label: string; to: string }>;
  defaultOpen?: boolean;
  /** Anchor id (HelpCenter: faq-<topic>-q<n>), so a link can land on this one question. */
  id?: string;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      id={id}
      className="scroll-mt-24 border-b last:border-0"
      style={{ borderColor: "hsl(var(--olivewood) / 0.18)" }}
    >
      {/* The shared row (Q2709): its hover is the sanctioned tint, not a fade. -mx-3 cancels the row's px-3 so the
          question stays on the hairline's left edge and the tint reaches 12px past it on both sides. */}
      <ListRow
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="-mx-3 w-[calc(100%+1.5rem)] items-start gap-6 py-5 sm:py-6"
        trailing={
          <ChevronDown
            className="w-5 h-5 shrink-0 mt-1 transition-transform duration-200"
            style={{
              color: "hsl(var(--olivewood))",
              transform: open ? "rotate(180deg)" : "rotate(0deg)",
            }}
            aria-hidden
          />
        }
      >
        <span
          className="font-sans font-semibold text-ds-15 sm:text-ds-17 leading-snug"
          style={{ color: "hsl(var(--ink-deep))" }}
        >
          {q}
        </span>
      </ListRow>
      {open && (
        <div className="pb-5 sm:pb-6 pr-8">
          <div className="space-y-3" data-faq-answer="">
            {a.split(/\n{2,}/).map((part) => (
              <p
                key={part}
                className="font-sans text-ds-14 sm:text-ds-15 leading-relaxed"
                style={{ color: "hsl(var(--olivewood) / 0.9)" }}
              >
                {part}
              </p>
            ))}
          </div>
          {links && links.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1" data-faq-links="">
              {links.map((l) => (
                <Link key={l.to} to={l.to} className="inline-flex min-h-11 items-center font-sans font-semibold text-ds-14 text-primary underline underline-offset-2">
                  {l.label}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default FaqRow;
