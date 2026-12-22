import type { ReactNode } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";

/**
 * THE END OF A BROWSE LIST (owner, 2026-10-19): when a Browse list runs out,
 * short lists included, it ends on a friendly card in the shared empty-state
 * style instead of just stopping. One component for Declutter, Shops and Homes.
 * Jobs has a quieter end of its own (JobsEndCard and GuestListEnd: one "Get job alerts" button; owner 12-22, D-053).
 *
 * It never promises what we don't do (lead, 2026-10-19): "Widen distance" only
 * where the section HAS a distance filter and it is not already at its widest.
 * With no widen action the card says
 * "That's everything for now. Check back soon." Guard:
 * src/test/browseEndCard.test.tsx.
 *
 * Owner 2026-11-17 (signed-in tweaks, item 3): the card's round check-mark disc, alone under the last job, read as a
 * stray button. The end is now plain text (a small line and its body), with no icon; the actions stay.
 */
export function BrowseEndCard({
  onWiden,
  widenLabel = wordInLang("jh.end.widenBtn", "Widen distance"),
  footnote,
  title,
}: {
  /** The section's own end line; else the shared wording. */
  title?: string;
  /** Omit where there is no distance filter, or it is already "Any distance". */
  onWiden?: () => void;
  widenLabel?: string;
  /** A quiet line under the card's actions, inside the card (Declutter's "Can't find it?" link, owner 2026-10-28). */
  footnote?: ReactNode;
}) {
  // Audit 11-30 High #4: the end of the list in the reader's language (English stays as written).
  const body = onWiden ? wordInLang("jh.end.widen", "Widen your distance to see more.") : wordInLang("jh.end.back", "Check back soon.");
  return (
    <div data-testid="browse-end-card" className="flex flex-col items-center gap-1 px-4 pt-4 pb-6 text-center">
      <p className="text-ds-14 font-semibold text-foreground">{title ?? (onWiden ? wordInLang("jh.end.everythingNear", "That's everything nearby.") : wordInLang("jh.end.everything", "That's everything for now."))}</p>
      <p className="text-ds-13 text-muted-foreground">{body}</p>
      {onWiden && (
        <Button type="button" size="sm" onClick={onWiden} className="mt-2 rounded-full">
          {widenLabel}
        </Button>
      )}
      {footnote && <div className="mt-2 text-ds-13 text-muted-foreground">{footnote}</div>}
    </div>
  );
}
