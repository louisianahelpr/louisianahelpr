import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useHeaderSearchSlot } from "./headerSearchSlot";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { SearchIconButton } from "@/components/ui/SearchIconButton";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * THE ONE BROWSE SEARCH ROW (owner, 2026-10-19: "make layout consistent so the
 * shells are in the same place for each"). Every section's Browse (Jobs,
 * Declutter, Shops, Homes) opens on this exact row under its toggle: a
 * magnifier, a "Search <section>" field, Clear while there is text, and the
 * filter button INSIDE the row's right edge, wearing a count badge while a
 * filter is on. One component, so the four cannot drift apart again (Shops
 * had a plain "All shops" button; Homes was 4px taller).
 *
 * Below 360px the PLACEHOLDER steps down to 13px so the longest one ("Homes
 * for sale: City or ZIP") is whole at 320; what you type stays 15px.
 *
 * Geometry is pinned by e2e/prod-audit/section-shell-alignment.spec.ts.
 *
 * JUST THE ICON (owner 11-21, pop-up): the row starts as the shared magnifier (SearchIconButton) with the filter button
 * beside it; a tap opens the field in its place, focused. Escape or its X clears the words and folds it back; it folds
 * on leaving only while empty, so a query keeps it open and visible. Guard: src/test/searchIsAnIconEverywhere1121.test.tsx.
 *
 * FOCUS: the pill is the one ring (deep audit #46, 2026-10-28). It is an OUTLINE on the form, because the T2
 * card rule in index.css pins every .bg-card box-shadow with !important, so a `ring-*` (a box-shadow) never
 * painted; and the input drops the global outline (`focus-visible:outline-none`), which had drawn a square
 * box around the words inside the pill. Guard: src/test/oneFocusRingOnFields.test.ts.
 */
export function SectionSearchRow({
  value,
  onChange,
  placeholder,
  searchLabel,
  onSubmit,
  filterCount = 0,
  filtersOpen = false,
  onFilters,
  filtersLabel,
  filtersButtonRef,
  testId,
  pinned = false,
  openOnArrive = false,
}: {
  value: string;
  onChange: (v: string) => void;
  /** "Search jobs", "Search shops", "City or ZIP"... */
  placeholder: string;
  /** The search landmark's name; defaults to the placeholder. */
  searchLabel?: string;
  /** Enter in the field (the list already filters as you type). */
  onSubmit?: () => void;
  /** Filters on; > 0 shows the count badge. */
  filterCount?: number;
  filtersOpen?: boolean;
  /** Opens the filters. Omitted where the filters are already on screen (Declutter's desktop column): no button then. */
  onFilters?: () => void;
  /** Overrides the button's name, e.g. "Filters, within 10 miles". */
  filtersLabel?: string;
  filtersButtonRef?: RefObject<HTMLButtonElement>;
  testId?: string;
  /** Always open: a list filter inside a panel, not a page header (Declutter's Manager panel). */
  pinned?: boolean;
  /**
   * SHO-023: start open and focused, because another tab's search icon brought the member here to search
   * (SectionSearchBar's link mode sends { focusSectionSearch: true }). Read once, on mount.
   */
  openOnArrive?: boolean;
}) {
  const active = filterCount > 0;
  // Owner 11-08 (the Vinted header): on a phone section screen that opened its bar's search slot, the row draws there.
  const slot = useHeaderSearchSlot();
  const [opened, setOpened] = useState(openOnArrive);
  const open = pinned || opened || value.length > 0;
  const inputRef = useRef<HTMLInputElement>(null);
  const iconRef = useRef<HTMLButtonElement>(null);
  // Focus follows the tap that opened it, and goes back to the icon after a close; never on a load that carries words.
  const focusOnOpen = useRef(openOnArrive);
  const iconOnClose = useRef(false);
  useEffect(() => {
    if (open && focusOnOpen.current) {
      focusOnOpen.current = false;
      inputRef.current?.focus({ preventScroll: true });
    } else if (!open && iconOnClose.current) {
      iconOnClose.current = false;
      iconRef.current?.focus({ preventScroll: true });
    }
  }, [open]);
  // SHO-023: arriving to search, the field takes focus where it finally sits: the phone bar's slot registers after this
  // row's first paint, which moves the row (and its input) into the bar, so the focus follows the slot.
  useEffect(() => {
    if (!openOnArrive) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [openOnArrive, slot]);
  const close = () => {
    if (value) onChange("");
    iconOnClose.current = true;
    setOpened(false);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit?.();
  };
  const filtersName = filtersLabel ?? (active ? wordInLang("section.filtersActive", `Filters (${filterCount} active)`, { n: filterCount }) : wordInLang("section.filters", "Filters"));
  const filterButton = onFilters && (
    <button
      ref={filtersButtonRef}
      type="button"
      onClick={onFilters}
      // SHO-014: "Filtros" in Español (shared by every section's search row).
      aria-label={filtersName}
      // V-100 (visual audit 12-03): the sliders icon says what it is on hover, as the search icon beside it does.
      title={filtersName}
      aria-expanded={filtersOpen}
      data-state={active ? "active" : "inactive"}
      className={`btn-press relative shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${active || filtersOpen ? "bg-[hsl(var(--bark)/0.12)] text-[hsl(var(--bark))]" : "text-muted-foreground"}`}
    >
      <SlidersHorizontal className="w-[18px] h-[18px]" aria-hidden />
      {active && (
        <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-primary text-primary-foreground text-ds-9 font-bold flex items-center justify-center">
          {filterCount}
        </span>
      )}
    </button>
  );
  const row = !open ? (
    <div data-section-search="" data-testid={testId} data-in-header={slot ? "" : undefined} className="flex items-center justify-end gap-1">
      <SearchIconButton ref={iconRef} label={searchLabel ?? placeholder} onClick={() => { focusOnOpen.current = true; setOpened(true); }} />
      {filterButton}
    </div>
  ) : (
    <form
      role="search"
      aria-label={searchLabel ?? placeholder}
      onSubmit={submit}
      data-section-search=""
      data-search-open=""
      data-testid={testId}
      data-in-header={slot ? "" : undefined}
      className="flex items-center gap-2 h-10 data-[in-header]:h-11 pl-3.5 pr-1 rounded-full border border-border bg-card focus-within:outline focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-[hsl(var(--ring))]"
    >
      <Search className="w-[18px] h-[18px] text-muted-foreground shrink-0" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); close(); } }}
        onBlur={(e) => {
          // Leaving for the X or Filters inside this row is not leaving it; words keep it open.
          if (e.currentTarget.form?.contains(e.relatedTarget as Node | null)) return;
          if (!e.currentTarget.value) setOpened(false);
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="search"
        className="flex-1 min-w-0 bg-transparent text-ds-15 text-foreground outline-none focus-visible:outline-none placeholder:text-muted-foreground max-[359px]:placeholder:text-ds-13 [&::-webkit-search-cancel-button]:hidden"
      />
      {(!pinned || value) && <button type="button" aria-label={pinned ? "Clear search" : "Close search"} onClick={close} className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-muted-foreground">
        <X className="w-4 h-4" aria-hidden />
      </button>}
      {filterButton}
    </form>
  );
  return slot ? createPortal(row, slot) : row;
}
