import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";
import { ListRow } from "@/components/ui/ListRow";
import { wordInLang as wl } from "@/lib/i18n/inLang";

/** FTU-0919: "louisianahelpr.com/safety" in an answer is a tap to that page, not text to retype. Found by plain string
 *  search (the address is our own, written in our own copy), then the page name after it: letters, digits and dashes. */
const SITE = "louisianahelpr.com/";
const PAGE_NAME = /^[a-z0-9-]+/;
function answerParts(text: string): Array<string | { path: string; shown: string }> {
  const out: Array<string | { path: string; shown: string }> = [];
  let rest = text;
  for (let at = rest.indexOf(SITE); at >= 0; at = rest.indexOf(SITE)) {
    const name = PAGE_NAME.exec(rest.slice(at + SITE.length))?.[0];
    if (!name) {
      out.push(rest.slice(0, at + SITE.length));
      rest = rest.slice(at + SITE.length);
      continue;
    }
    out.push(rest.slice(0, at), { path: `/${name}`, shown: `${SITE}${name}` });
    rest = rest.slice(at + SITE.length + name.length);
  }
  out.push(rest);
  return out;
}
const AnswerText = ({ text }: { text: string }) => (
  <>
    {answerParts(text).map((part, i) =>
      typeof part === "string" ? (
        part
      ) : (
        <Link key={i} to={part.path} className="underline underline-offset-2">
          {part.shown}
        </Link>
      ),
    )}
  </>
);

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
  a: string;
  defaultOpen?: boolean;
  /** Anchor id (HelpCenter: faq-<topic>-q<n>), so a link can land on this one question. */
  id?: string;
  /** FTU-0939: pages the answer names (Fees, Community rules, Settings), drawn as tappable links under it. */
  links?: ReadonlyArray<{ to: string; key: string; en: string }>;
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
          {/* FTU-1548: a long answer is split into short paragraphs at its blank lines. */}
          <div className="space-y-3" data-faq-answer="">
            {a.split(/\n{2,}/).map((part) => (
              <p
                key={part}
                className="font-sans text-ds-14 sm:text-ds-15 leading-relaxed"
                style={{ color: "hsl(var(--olivewood) / 0.9)" }}
              >
                <AnswerText text={part} />
              </p>
            ))}
          </div>
          {links && links.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-x-4" data-faq-answer-links="">
              {links.map((l) => (
                <Link key={l.to} to={l.to} className="inline-flex min-h-11 items-center font-sans text-ds-14 sm:text-ds-15 font-semibold underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
                  {wl(l.key, l.en)}
                </Link>
              ))}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default FaqRow;
