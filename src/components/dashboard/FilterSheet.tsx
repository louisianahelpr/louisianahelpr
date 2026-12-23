import { useState, type ReactNode, type RefObject } from "react";
import { ChevronDown } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";
import {
  Sheet,
  SheetContent,
  SheetHero,
} from "@/components/ui/sheet";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useLanguage } from "@/lib/i18n/language";
import { FilterSheetFooter } from "@/components/dashboard/filterSheet/FilterSheetFooter";
import { FilterDropdown } from "@/components/dashboard/filterSheet/FilterDropdown";

/**
 * FilterSheet — the ONE filter presentation used across the app.
 *
 * One shared `Sheet`: on phone and native the slide-up sheet glued to the
 * bottom edge (grab handle, owner 2026-10-18 tweak 6); on desktop web the
 * centred 520px modal (lead review of board 24, 2026-10-20; it used to be a
 * dropdown docked off the Filters button that opened ~1070px wide over the
 * list and half the map). It stacks filter controls as titled sections. Every
 * surface that needs filters (Browse / Dashboard, Activity, Guest) opens
 * this same component so the UX is identical everywhere.
 *
 * It's section-agnostic: each surface passes the `sections` it supports and
 * the sheet renders only those. The job surfaces build theirs with
 * `buildJobFilterSections` (filterSheet/jobFilterSections.tsx).
 *
 * Board 24: a sticky footer on both presentations, "Clear all" (olive text
 * link) on the left and one primary "Show jobs" on the right that closes the
 * panel. The button carries a number ONLY when the caller passes an exact
 * count for the whole filtered set (`resultCount`); a count of loaded pages
 * is never shown.
 */

export interface FilterSheetSection {
  /** Stable key for React. */
  key: string;
  /** Uppercase section eyebrow, e.g. "Sort by". */
  title: string;
  /** The section's controls. */
  content: ReactNode;
  /**
   * Optional compact control rendered on the SAME line as the eyebrow,
   * right-aligned — for a mode switch that belongs with a section but does
   * not earn a section of its own (Browse mounts the List⇄Map toggle here,
   * on Sort by). Keep it to one small control; anything taller than the
   * eyebrow line belongs in `content`.
   */
  trailing?: ReactNode;
  /**
   * M10 (iOS design audit 11-16): a section the sheet folds behind ONE "More filters" row after the always-shown
   * ones, so a long filter set (Declutter's was about 2,164px at 375, over the 1,200px sheet budget) opens short.
   */
  more?: boolean;
  /** This section holds a filter in effect: the "More filters" row starts open when any folded section does. */
  active?: boolean;
  /**
   * D-054 (design audit 12-21): the section is one closed row, its title and the choice in effect, that opens on tap.
   * The sheet used to open on every pill at once (categories, sorts, a slider, distances).
   * Guard: src/test/filterClosedRows1222.test.tsx.
   */
  row?: { value: ReactNode };
}

export interface FilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sections to render, top to bottom. */
  sections: FilterSheetSection[];
  /** Count of currently-active filters — drives the header subtitle. */
  activeFilterCount: number;
  /** Clears every filter this sheet controls ("Clear all" in the footer). */
  onClearAll?: () => void;
  /** Heading, e.g. "Filter jobs". */
  title?: string;
  /** Exact size of the whole filtered set, or null/undefined when it is not
   *  known exactly (more pages to load, still loading): the button then
   *  reads "Show jobs" with no number. */
  resultCount?: number | null;
  /** [singular, plural] noun for the button, e.g. ["job", "jobs"]. */
  resultNoun?: readonly [string, string];
  /**
   * The Filters button that opens this sheet. It lives in a different
   * component (BrowseTasksActions / SectionSearchRow), so it cannot be a
   * SheetTrigger; closing returns focus to it through this ref.
   */
  anchorRef?: RefObject<HTMLElement | null>;
  /** Action rows rendered after the last section, above the footer —
   *  for rows that OPEN something (Saved Searches) rather than filter. */
  footer?: ReactNode;
  /** The words on the "More filters" row (the caller's dictionary); English by default. */
  moreLabel?: string;
}

/** Uppercase eyebrow + content, the standard section shell. The eyebrow is
 *  brand olive rather than gray — the section labels are the sheet's skeleton,
 *  and painting them in the brand's structural color is what makes this
 *  surface read as OURS instead of unstyled Radix (see the density &
 *  brand-surface-fit block in the audit standard). */
function Section({ sectionKey, title, trailing, children }: { sectionKey?: string; title: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <div data-filter-section={sectionKey} className="pt-2.5 first:pt-0 border-t border-[hsl(var(--bark)/0.10)] first:border-t-0">
      <div className="flex items-center justify-between gap-3 mb-1">
        {/* Quiet gray sans eyebrow — owner's explicit pick (2026-08-24) over
            both the olive sans and the sienna-serif variants tried in the
            brand pass. The sheet's brand voice lives in the chips, switches
            and surface; the labels stay quiet. */}
        <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-widest">
          {title}
        </p>
        {trailing}
      </div>
      {children}
    </div>
  );
}

/** D-054: one filter as a closed row: title, the choice in effect, a chevron. Tapping it opens the controls below. */
function RowSection({ section }: { section: FilterSheetSection }) {
  const [open, setOpen] = useState(false);
  const id = `filter-row-${section.key}`;
  return (
    <div data-filter-section={section.key} className="border-t border-[hsl(var(--bark)/0.10)] first:border-t-0">
      <div className="flex items-center gap-3">
        <ListRow
          data-filter-row=""
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="-mx-3 min-w-0 flex-1 text-ds-15 font-semibold text-foreground"
          trailing={
            <span className="ml-auto flex min-w-0 items-center gap-2">
              <span className="truncate text-ds-13 font-normal text-muted-foreground" title={typeof section.row?.value === "string" ? section.row.value : undefined} data-filter-row-value="">{section.row?.value}</span>
              <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
            </span>
          }
        >
          {section.title}
        </ListRow>
        {section.trailing}
      </div>
      {open && <div id={id} className="pb-2.5 pt-1">{section.content}</div>}
    </div>
  );
}

/** The panel's contents — the titled sections and the action rows.
 *  Shared by the phone sheet and the desktop modal so the two
 *  presentations cannot drift into two different filter sets. */
function FilterBody({
  sections,
  footer,
  moreLabel = "More filters",
}: Pick<FilterSheetProps, "sections" | "footer" | "moreLabel">) {
  const shown = sections.filter((s) => !s.more);
  const folded = sections.filter((s) => s.more);
  // M10: folded sections stay folded until asked for, unless one of them is already filtering the list.
  const [moreOpen, setMoreOpen] = useState(() => folded.some((s) => s.active));
  const section = (s: FilterSheetSection) => s.row ? <RowSection key={s.key} section={s} /> : (
    <Section key={s.key} sectionKey={s.key} title={s.title} trailing={s.trailing}>
      {s.content}
    </Section>
  );
  return (
    <>
      <div className="px-5 pb-3 space-y-2.5">
        {shown.map(section)}
        {folded.length > 0 && (
          <div className="border-t border-[hsl(var(--bark)/0.10)] pt-1" data-filter-more="">
            {/* The shared disclosure row (ListRow), its 44px floor and tint; -mx-3 keeps the label on the eyebrows' edge. */}
            <ListRow
              aria-expanded={moreOpen}
              aria-controls="filter-sheet-more"
              onClick={() => setMoreOpen((o) => !o)}
              className="-mx-3 w-[calc(100%+1.5rem)] text-ds-15 font-semibold text-foreground"
              trailing={<ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${moreOpen ? "rotate-180" : ""}`} />}
            >
              {moreLabel}
            </ListRow>
          </div>
        )}
        {folded.length > 0 && moreOpen && <div id="filter-sheet-more" className="space-y-2.5">{folded.map(section)}</div>}
      </div>

      {/* Action rows (open-a-dialog things like Saved Searches) sit here with
          the footer — the actions live together at the end, after every
          control, instead of one wearing a filter section's clothes. */}
      {footer && <div className="px-5 pb-2">{footer}</div>}

    </>
  );
}

export function FilterSheet({
  open,
  onOpenChange,
  sections,
  activeFilterCount,
  onClearAll,
  anchorRef,
  footer,
  title = "Filters",
  resultCount,
  resultNoun = ["result", "results"],
  moreLabel,
}: FilterSheetProps) {
  // Area 04 #2 (11-18): the job sections' words come from t(), so the sheet redraws when the language changes.
  useLanguage();
  const webDesktop = useIsWebDesktop();
  const footerBar = (compact: boolean) => (
    <FilterSheetFooter
      activeFilterCount={activeFilterCount}
      onClearAll={onClearAll}
      onDone={() => onOpenChange(false)}
      resultCount={resultCount}
      resultNoun={resultNoun}
      compact={compact}
    />
  );
  // Desktop website: a small drop-down under the Filters button, over the page
  // as it is (owner 2026-10-28, like Notifications). Phone and native: the sheet.
  if (webDesktop) {
    return (
      <FilterDropdown open={open} onOpenChange={onOpenChange} anchorRef={anchorRef} label={title} footer={footerBar(true)}>
        <FilterBody sections={sections} footer={footer} moreLabel={moreLabel} />
      </FilterDropdown>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        // Phone + native: the slide-up sheet glued to the bottom edge with a
        // grab handle (owner 2026-10-18, tweak 6). The desktop website opens
        // FilterDropdown above instead.
        floor
        // The Filters button that opened this is outside the sheet, so Radix
        // has no trigger to hand focus back to; return it there ourselves.
        onCloseAutoFocus={(event) => {
          const button = anchorRef?.current;
          if (!button) return;
          event.preventDefault();
          button.focus({ preventScroll: true });
        }}
        // THE HEADER NEVER SCROLLS (owner 2026-10-21: "Filter jobs" cut off at
        // the top-left, over the sheet edge). The whole sheet used to be the
        // scroller, so the first flick slid the title, the grab handle and the
        // X up under the rounded top edge. Now the sheet is a fixed column:
        // title row, then ONE scrolling body, then the footer.
        // Guard: src/test/browseCategoryGroups.test.tsx.
        className="max-h-[85dvh] flex flex-col overflow-hidden p-0 sm:p-0 gap-0 bg-premium-page"
      >
        {/* Title only: no eyebrow, no subtitle. The active-filter count shows
            as a badge on the Filters button, and the footer carries Clear all. */}
        {/* The floor sheet pads its hero in index.css (.sheet-floor.p-0). */}
        <SheetHero title={title} />

        <div data-filter-sheet-body="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <FilterBody sections={sections} footer={footer} moreLabel={moreLabel} />
        </div>
        {footerBar(false)}
      </SheetContent>
    </Sheet>
  );
}
