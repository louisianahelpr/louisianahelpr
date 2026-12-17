import { ListRow } from "@/components/ui/ListRow";
import { wordInLang } from "@/lib/i18n/inLang";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

// Home's grouped lists (Needs you, Coming up, Recent messages), out of StatusBoxes.tsx (Shops train 12-16): Home
// draws these on its first screen but never the status chips, and with both in one file the chips' code and
// ChoiceChip rode Home's critical path (/home sat over its budget, Q178).

/** A grouped list: uppercase header + count + optional "See all", then a flat card. */
export function GroupSection({
  title,
  count,
  onSeeAll,
  seeAllLabel = wordInLang("sys.status.seeAll", "See all"),
  links,
  children,
}: {
  title: string;
  count?: number;
  onSeeAll?: () => void;
  seeAllLabel?: string;
  /** FTU-0096 (fix queue 12-03): a list of two kinds names each kind's own list in place of one "See all". */
  links?: readonly { label: string; onClick: () => void }[];
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {title}
          {count !== undefined && <span className="ml-1.5 text-foreground/70">{count}</span>}
        </h2>
        {links && links.length > 0 ? (
          <span data-group-links="" className="flex items-baseline gap-4">
            {links.map((l) => (
              <InlineTextButton data-fab-clear="" key={l.label} onClick={l.onClick} className="tap-44 text-ds-13 font-semibold text-primary">
                {l.label}
              </InlineTextButton>
            ))}
          </span>
        ) : onSeeAll && (
          <InlineTextButton data-fab-clear="" onClick={onSeeAll} className="tap-44 text-ds-13 font-semibold text-primary">
            {seeAllLabel}
          </InlineTextButton>
        )}
      </div>
      <div className="liquid-glass overflow-hidden">{children}</div>
    </section>
  );
}

/** One row inside a GroupSection card. */
export function GroupRow({
  title,
  meta,
  note,
  right,
  onClick,
  last,
  leading,
}: {
  title: ReactNode;
  meta?: ReactNode;
  note?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  last?: boolean;
  leading?: ReactNode;
}) {
  return (
    <ListRow variant="flush"
      onClick={onClick}
      className={`btn-press w-full text-left flex items-center gap-3 px-4 py-3 ${last ? "" : "border-b border-border/70"} min-h-11`}
    >
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block text-ds-15 font-semibold truncate" title={full(title)}>{title}</span>
        {meta && <span className="block text-ds-13 text-muted-foreground truncate mt-0.5" title={full(meta)}>{meta}</span>}
        {note && <span className="block text-ds-13 text-[hsl(var(--accent-ink))] truncate mt-0.5" title={full(note)}>{note}</span>}
      </span>
      {right ?? <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />}
    </ListRow>
  );
}

/** The full text of a clipped line, for its `title` (Q108), when the line is plain text. */
function full(n: ReactNode): string | undefined {
  return typeof n === "string" || typeof n === "number" ? String(n) : undefined;
}
