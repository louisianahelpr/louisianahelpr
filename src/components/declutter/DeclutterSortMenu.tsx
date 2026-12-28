/**
 * The phone results bar's Sort menu (DeclutterResultsBar, owner 11-14 Depop/Vinted audit item 7), in its own chunk.
 * Radix's dropdown menu (~14 KB gz with its popper) is not on Declutter's first screen: the bar appears only once a
 * search is typed, and it fetches this file when it mounts (Q178 critical-path budget, /declutter).
 * Guard: src/test/declutterDepopPhoneLayout.test.tsx.
 */
import { ArrowUpDown, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { DeclutterSort } from "@/lib/declutter/browseFilters";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";

export default function DeclutterSortMenu({ sorts, sort, onSort, defaultOpen, how }: {
  sorts: DeclutterSort[];
  sort: DeclutterSort;
  onSort: (s: DeclutterSort) => void;
  /** Tapped before this chunk arrived: open as soon as it is drawn. */
  defaultOpen: boolean;
  /** How the list is ordered now, in a sentence (sortHowKeys). DBR-12: under the choices, not above the items. */
  how: string;
}) {
  const { t } = useLanguage();
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="min-w-0 flex-1 gap-1.5 px-2 text-ds-13 font-semibold" data-results-sort="" data-sort-ready=""
          aria-label={t("decl.sortNow", { sort: t(`decl.sort.${sort}` as MsgKey) })}>
          <ArrowUpDown className="hidden h-4 w-4 shrink-0 min-[360px]:block" aria-hidden />
          {/* DEC-018: the button names the order the list is in now (the icon says it is Sort). */}
          <span className="truncate">{t(`decl.sort.${sort}` as MsgKey)}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[12rem]">
        {sorts.map((s) => (
          <DropdownMenuItem key={s} className="min-h-11 gap-2" data-sort-choice={s} aria-checked={s === sort} role="menuitemradio" onSelect={() => onSort(s)}>
            <Check className={`h-4 w-4 ${s === sort ? "" : "invisible"}`} aria-hidden />
            {t(`decl.sort.${s}` as MsgKey)}
          </DropdownMenuItem>
        ))}
        <p className="max-w-[16rem] px-2 pb-1.5 pt-1 text-ds-12 text-muted-foreground" data-results-how="">{how}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
