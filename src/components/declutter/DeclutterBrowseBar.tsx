/**
 * Declutter Browse's filters, as Jobs' Browse lays out its own (owner 10-30: search and filter "beside the gear"): the
 * search (opens in place, leftward) and the Filters square ride at the END of the tabs row at every width
 * (DeclutterBrowseView's `end`), with the map toggle and Browse's count on desktop. The filter button opens the ONE
 * shared FilterSheet (the sheet on a phone, the centred panel on desktop), holding Declutter's sections
 * (DeclutterFilterPanel) with "Clear all" and a live "Show N items" footer; on a phone it also holds Jobs' "View"
 * (List / Map) choice. Any distance is the default (owner, 2026-10-19).
 */
import type { RefObject } from "react";
import { FilterSheet, type FilterSheetSection } from "@/components/dashboard/FilterSheet";
import { BrowseViewToggle } from "@/components/dashboard/browseTasksToolbar/BrowseViewToggle";
import type { DeclutterOrigin } from "./useDeclutterOrigin";
import { ListRowLink } from "@/components/ui/ListRow";
import { useFeature } from "@/hooks/useFeature";
import { ChevronRight } from "lucide-react";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import "@/lib/i18n/enDeclutter";

export interface OriginAsk {
  origin: DeclutterOrigin;
  asked: boolean;
  asking: boolean;
  canAskAgain: boolean;
  deviceNote: string | null;
  askDevice: () => void;
  /** The profile's ZIP code, for "Miles from 70501" (DA-10); absent where the screen does not name it. */
  zip?: string | null;
  /** A signed-out guest (BUY-16): no profile, so never "add your ZIP code in your profile" (AUD31-75). */
  guest?: boolean;
  /** DEC-010: the miles come from where a saved search was saved (`near=`). */
  fromSavedSearch?: boolean;
}

/** Whether to offer "Use my location" / "Try my location again": not while asking, not once the device gave a fix. */
export function offerAsk(ask: OriginAsk): boolean {
  const fromDevice = ask.origin.status === "ready" && ask.origin.source === "device";
  return !fromDevice && (!ask.asked || ask.canAskAgain);
}

/** D-071: on a phone Wanted is a choice in Filters, not a tab. A page of its own, so a row that goes there. Free is a
 *  chip under Category. Only while Wanted is on for the member. */
function WantedRow() {
  if (!useFeature("declutter_wanted")) return null;
  return (
    <ListRowLink to="/declutter?tab=wanted" data-testid="filters-wanted-row" className="-mx-3 w-[calc(100%+1.5rem)] text-ds-15 font-semibold text-foreground">
      <span className="min-w-0 flex-1">
        {t("decl.tab.wanted")}
        <span className="block text-ds-13 font-normal text-muted-foreground">{t("decl.tabHint.wanted")}</span>
      </span>
      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
    </ListRowLink>
  );
}

/** The shared filter sheet with Declutter's sections; `view` adds Jobs' List / Map choice (phone only). */
export function DeclutterFilterSheet({
  open,
  onOpenChange,
  sections,
  filterCount,
  shown,
  onClearAll,
  anchorRef,
  view,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: FilterSheetSection[];
  filterCount: number;
  shown: number | null;
  onClearAll: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  view?: { value: "list" | "map"; set: (v: "list" | "map") => void };
}) {
  // M10 (iOS design audit 11-16): List | Map rides on Sort's title line (FilterSheet's `trailing`, as the sheet's own
  // doc names it), not a section of its own. Sort was the first row until owner 11-25 put Category first; the toggle
  // stays with Sort (a view choice beside how the list is ordered, not beside a category).
  const at = Math.max(0, sections.findIndex((s) => s.key === "sort"));
  const all: FilterSheetSection[] = view && sections.length > 0
    ? sections.map((s, i) => (i === at ? { ...s, trailing: <BrowseViewToggle className="w-auto" view={view.value} setView={view.set} onSelect={() => onOpenChange(false)} /> } : s))
    : sections;
  return (
    <FilterSheet
      open={open}
      onOpenChange={onOpenChange}
      anchorRef={anchorRef}
      title={t("decl.sheet.title")}
      sections={all}
      activeFilterCount={filterCount}
      onClearAll={onClearAll}
      resultCount={shown}
      resultNoun={["item", "items"]}
      moreLabel={t("decl.sheet.more")}
      footer={view ? <WantedRow /> : undefined}
    />
  );
}
