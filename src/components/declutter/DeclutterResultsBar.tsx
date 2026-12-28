/**
 * Declutter search results on a phone (owner 11-14, Depop/Vinted audit item 7): while a search is typed, the query
 * sits above the grid as a heading ("“lamp”", how many found), with ONE compact Filter | Sort bar right above the
 * cards, as Depop's results page has. Filter opens the same filter sheet as the search bar's Filters button; Sort offers the same
 * choices as the sheet's Sort row (sortChoices). Nothing new is filtered. Desktop keeps its own header row.
 * Guard: src/test/declutterDepopPhoneLayout.test.tsx.
 */
import { lazy, Suspense, useEffect, useState, type ReactNode, type Ref } from "react";
import { ArrowUpDown, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadModule, untilReload } from "@/lib/loadModule";
import { TYPE } from "@/components/ui/designScale";
import type { DeclutterSort } from "@/lib/declutter/browseFilters";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";
import "@/lib/i18n/enDeclBrowseHow";

/**
 * How many items the search found, beside its "Alert me". DBR-12 (audit 12-27): the words themselves are in the search box
 * right above, so the heading that repeated them is for screen readers only.
 */
export function DeclutterResultsHead({ query, count, save }: { query: string; count: number | null; save?: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-center justify-between gap-2" data-results-head="">
      <h2 className="sr-only" data-results-query="">{`“${query.trim()}”`}</h2>
      {/* Area 05 #23 (11-18): with nothing found the empty state below says so; "0 items" above it said it twice. */}
      {count !== null && count > 0 && (
        <p className={`${TYPE.sm} font-semibold`} data-results-count="">
          {count === 1 ? t("decl.results.one") : t("decl.results.many", { n: count })}
        </p>
      )}
      {save && <span className="ml-auto flex min-h-11 items-center">{save}</span>}
    </div>
  );
}

const loadSortMenu = () => loadModule(() => import("./DeclutterSortMenu"));
const DeclutterSortMenu = lazy(async () => (await loadSortMenu()) ?? untilReload());

/**
 * Vinted vs Declutter 12-11 #14: one plain line on how the results are ordered (inside the Sort menu since DBR-12), true to
 * applyBrowseFilters: the chosen order, whole-word title matches first under Closest and Newest while searching, and
 * items on hold for someone else last.
 */
export function sortHowKeys(sort: DeclutterSort, searching: boolean): MsgKey[] {
  const keys: MsgKey[] = [`decl.how.${sort}` as MsgKey];
  if (searching && (sort === "closest" || sort === "newest")) keys.push("decl.how.words");
  keys.push("decl.how.held");
  return keys;
}

/** DBR-12: the four fit one row at 320 and 375 ("Closest first" was cut at the edge); a long sort name ends in dots. */
const BAR_ITEM = "gap-1.5 px-2 text-ds-13 font-semibold";

/** The compact Filter | Price | Condition | Sort bar right above the results grid. */
export function DeclutterResultsBar({ filterCount, onFilters, sorts, sort, onSort, filtersRef, searching = false }: {
  filterCount: number;
  /** Opens the filter sheet; Price and Condition pass their section so the sheet scrolls to it. */
  onFilters: (section?: "price" | "condition") => void;
  searching?: boolean;
  /** The sort choices the filter sheet offers right now (sortChoices). */
  sorts: DeclutterSort[];
  sort: DeclutterSort;
  onSort: (s: DeclutterSort) => void;
  filtersRef?: Ref<HTMLButtonElement>;
}) {
  const { t } = useLanguage();
  const [wantOpen, setWantOpen] = useState(false);
  useEffect(() => { void loadSortMenu(); }, []);
  return (
    // Audit 11-30 #79 (search-sort-zoom.png): `divide-x` drew the divider as the Sort pill's own left border, which
    // bends into an arc on a rounded-full button (every button is a pill: buttonsArePills). The divider is its own
    // straight 1px line between the two now.
    <div className="flex h-11 items-stretch overflow-x-auto border-y border-border" data-results-bar="">
      <Button ref={filtersRef} type="button" variant="ghost" size="sm" className={`${BAR_ITEM} shrink-0`} onClick={() => onFilters()}
        aria-label={filterCount > 0 ? `${t("decl.filters")} (${filterCount})` : t("decl.filters")} data-results-filter="">
        <SlidersHorizontal className="hidden h-4 w-4 min-[360px]:block" aria-hidden />
        {t("decl.filters")}
        {filterCount > 0 && <span aria-hidden className="rounded-full bg-primary px-1.5 text-ds-11 font-bold text-primary-foreground">{filterCount}</span>}
      </Button>
      {/* Vinted vs Declutter 12-11 #14: Price and Condition one tap away, beside Sort; each opens its part of the sheet. */}
      <span aria-hidden className="my-2 w-px shrink-0 bg-border" />
      <Button type="button" variant="ghost" size="sm" className={`${BAR_ITEM} shrink-0`} onClick={() => onFilters("price")} data-results-price="">
        {t("decl.sheet.price")}
      </Button>
      <Button type="button" variant="ghost" size="sm" className={`${BAR_ITEM} shrink-0`} onClick={() => onFilters("condition")} data-results-condition="">
        {t("decl.sheet.condition")}
      </Button>
      <span aria-hidden className="my-2 w-px shrink-0 bg-border" data-results-divider="" />
      {/* The menu's chunk is fetched as the bar mounts; until it is in, the same button stands in and a tap on it opens
          the menu once it arrives. */}
      <Suspense fallback={
        <Button type="button" variant="ghost" size="sm" className={`${BAR_ITEM} min-w-0 flex-1`} data-results-sort="" onClick={() => setWantOpen(true)}
          aria-label={t("decl.sortNow", { sort: t(`decl.sort.${sort}` as MsgKey) })}>
          <ArrowUpDown className="hidden h-4 w-4 shrink-0 min-[360px]:block" aria-hidden />
          <span className="truncate">{t(`decl.sort.${sort}` as MsgKey)}</span>
        </Button>
      }>
        <DeclutterSortMenu sorts={sorts} sort={sort} onSort={onSort} defaultOpen={wantOpen} how={sortHowKeys(sort, searching).map((k) => t(k)).join(" ")} />
      </Suspense>
    </div>
  );
}
