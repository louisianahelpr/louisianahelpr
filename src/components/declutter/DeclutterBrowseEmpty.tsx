/**
 * Browse's "nothing here" state: why, in one line, and the ways on. Moved out of DeclutterBrowseView (component size
 * ratchet, Q184), with DBR-08 (audit 12-27): when only the filters hide the matches it says so and keeps the words
 * ("Nothing for “lamp” in Kitchen. There are 4 without your filters."), where it used to say "Try another word".
 */
import { useNavigate } from "react-router-dom";
import { Sofa } from "lucide-react";
import type { ReactNode } from "react";
import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { Button } from "@/components/ui/button";
import { BROWSE_EMPTY_SLOT } from "@/components/sections/browseHeaderSpacing";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";
import type { DeclutterFilters } from "@/lib/declutter/browseFilters";
import { SELL_FREE_PATH } from "@/lib/declutter/sellChooser";
import type { LouisianaPlace } from "@/lib/louisianaPlace";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";
import { NothingForSaleActions, WantedLink } from "./DeclutterBrowseWanted";
import { widerMiles } from "./declutterBrowseParts";

export function DeclutterBrowseEmpty({ query, filters, filterCount, distanceOnly, maxMiles, located, nothingListed, guest, withoutFilters, nearSearch, town, guestAlert, onQuery, onZip, onTown, onWiden, onClearFilters, onShowAll }: {
  query: string;
  filters: DeclutterFilters;
  filterCount: number;
  /** DEC-037: a distance is the only thing on. */
  distanceOnly: boolean;
  maxMiles: number | null;
  located: boolean;
  /** Nobody else has anything for sale at all. */
  nothingListed: boolean;
  guest: boolean;
  /** How many items the words alone find, when the filters are what hides them; 0 otherwise. */
  withoutFilters: number;
  /** F310: the one-typo-away search that would find something. */
  nearSearch: string | null;
  /** FTUD-31: the town the search names. */
  town: LouisianaPlace | null;
  guestAlert: ReactNode;
  onQuery: (q: string) => void;
  onZip: (zip: string) => void;
  onTown: (town: LouisianaPlace) => void;
  onWiden: (miles: number | null) => void;
  /** Turns the filters off and keeps the words. */
  onClearFilters: () => void;
  onShowAll: () => void;
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const q = query.trim();
  // Audit 1110 F311: a ZIP in the search box finds no listing (it is a place, not a word).
  const zip = /^\d{5}$/.test(q);
  const only = (on: unknown) => !!on && filterCount === 1;
  const categoryName = filters.category && CATEGORY_LABEL[filters.category] ? t(`decl.cat.${filters.category}` as MsgKey) : t("decl.empty.thisCategory");
  const searched = q !== "" || filterCount > 0;
  const [title, body] = ((): [string, string] => {
    if (zip) return [t("decl.empty.zip", { q }), t("decl.emptyBody.zip")];
    if (withoutFilters > 0) {
      return [only(filters.category) ? t("decl.empty.searchInCategory", { q, category: categoryName }) : t("decl.empty.searchFiltered", { q }),
        withoutFilters === 1 ? t("decl.emptyBody.withoutFilters1") : t("decl.emptyBody.withoutFilters", { n: withoutFilters })];
    }
    if (q) return [t("decl.empty.search"), t("decl.emptyBody.search")];
    if (only(filters.freeOnly)) return [t("decl.empty.free"), t("decl.emptyBody.free")];
    if (distanceOnly) return [t("decl.empty.withinN", { miles: maxMiles ?? "" }), t("decl.emptyBody.close")];
    if (only(filters.tradesOnly)) return [t("decl.empty.trades"), t("decl.emptyBody.trades")];
    // The category line does not say "tap it again": the category chips left Browse for the filter sheet (owner 2026-10-21).
    if (only(filters.category)) return [t("decl.empty.category", { category: categoryName }), t("decl.emptyBody.category")];
    if (filterCount > 0) return [t("decl.empty.filters"), t("decl.emptyBody.filters")];
    if (nothingListed) return [t(located ? "decl.empty.none" : "decl.empty.noneAnywhere"), t("decl.emptyBody.none")];
    return [t("decl.empty.close"), t("decl.emptyBody.close")];
  })();
  return (
    // The shared empty state every Browse wears (owner, 2026-10-19: Homes' style, same place), in Jobs' slot (owner 11-12).
    <div className={BROWSE_EMPTY_SLOT} data-browse-empty-slot="">
      {/* Area 05 #9 (11-18): the floating "+ Sell" covered this state's own "Ask for…" link; it steps aside here. */}
      <HideSectionCreateFab />
      <BrowseEmptyState
        icon={Sofa}
        title={title}
        body={body}
        action={
          // Owner 2026-10-30 (via the lead): nothing for sale at all is a real empty state for everyone who has
          // Declutter, never "Opens soon": Sell something, and Post what you're looking for (NothingForSaleActions).
          !searched && nothingListed ? <NothingForSaleActions guest={guest} /> :
          <div className="flex flex-col items-center gap-2">
            {zip && (
              <Button type="button" variant="default" size="sm" className="rounded-full" data-testid="declutter-zip-near" onClick={() => onZip(q)}>
                {t("decl.zipNear", { zip: q })}
              </Button>
            )}
            {withoutFilters > 0 && (
              <Button type="button" size="sm" className="rounded-full" data-testid="declutter-clear-filters" onClick={onClearFilters}>{t("decl.clearFilters")}</Button>
            )}
            {town && (
              <Button type="button" variant="default" size="sm" className="rounded-full" data-testid="declutter-town-near" onClick={() => onTown(town)}>
                {t("decl.zipNear", { zip: town.name })}
              </Button>
            )}
            {nearSearch && (
              <Button type="button" size="sm" className="rounded-full" data-near-search={nearSearch} onClick={() => onQuery(nearSearch)}>
                {t("decl.searchInstead", { word: nearSearch })}
              </Button>
            )}
            {distanceOnly && maxMiles !== null && (
              <Button type="button" size="sm" className="rounded-full" data-widen-distance="" onClick={() => onWiden(widerMiles(maxMiles))}>
                {widerMiles(maxMiles) === null ? t("decl.anyDistance") : t("decl.widenTo", { miles: widerMiles(maxMiles) ?? "" })}
              </Button>
            )}
            {/* FTU-0711: the free-only empty line says "give something away", so it carries the button for it. */}
            {only(filters.freeOnly) && !q && (
              <Button type="button" size="sm" className="rounded-full" data-free-give-away="" onClick={() => navigate(SELL_FREE_PATH)}>{t("decl.fv.giveAway")}</Button>
            )}
            {searched && (
              <Button type="button" variant="outline" size="sm" className="rounded-full" data-testid="declutter-clear-search" onClick={onShowAll}>
                {/* Not "Clear search": that name is the search field's own ✕ (searchFieldsAllChecked). */}
                {t("decl.showAll")}
              </Button>
            )}
            {guestAlert}
            <WantedLink query={query} category={filters.category} guest={guest} />
          </div>
        }
      />
    </div>
  );
}
