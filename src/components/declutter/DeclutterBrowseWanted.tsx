/**
 * Browse's two ways to the Wanted tab, moved out of DeclutterBrowseView.tsx so that file stays under the component-size
 * threshold (Q4-93).
 *
 * FTU-0705 (fix queue 1203, Q4-93): a guest gets them too. useFeature is false for every signed-out viewer, so a guest's
 * empty search was a dead end. Declutter_wanted is on for everyone (feature_switches audience 'everyone', read on prod
 * 12-10), and a guest only sees Browse while Declutter is open to everyone. A guest's link goes to sign-up, which comes
 * back to the open Wanted form with the search words (wantedAskHref, or ?tab=wanted&post=1 with no words).
 * The guest branch ASSUMES Wanted is on for everyone: it does not read the switch, because the app has no read of a
 * switch's audience for a signed-out viewer. If declutter_wanted is ever narrowed or turned off, gate `guest` here
 * too, or a guest is sent through sign-up to a tab they cannot see.
 */
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";
import { EmptyStateActions } from "@/components/ui/EmptyStateActions";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { useFeature } from "@/hooks/useFeature";
import { SELL_START_PATH, WANTED_POST_PATH, wantedAskHref } from "@/lib/declutter/sellChooser";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";

/** Sign-up first, then back to `to` (a guest has no Wanted tab of their own yet). */
const viaSignup = (to: string) => `/signup?redirect=${encodeURIComponent(to)}`;

/**
 * "Can't find it? Post what you're looking for" (owner 2026-10-28: "add a wanted link at the bottom of browse"): a
 * quiet row under the list and inside the no-results state, to the Wanted tab. For a member only while
 * 'declutter_wanted' is on for them, so it is never a link to a view that is not there.
 * Guard: src/components/declutter/declutterTabs.test.tsx.
 */
export function WantedLink({ query = "", category = null, guest = false }: { query?: string; category?: string | null; guest?: boolean }) {
  const on = useFeature("declutter_wanted");
  const { t } = useLanguage();
  if (!on && !guest) return null;
  // A3-99: the search words go with it, into the open form (wantedAskHref).
  const what = query.trim();
  const to = what || category ? wantedAskHref(what, category) : WANTED_POST_PATH; // DEC-451: the form, not the hub
  return (
    <p className="flex min-h-11 items-center justify-center text-center">
      {/* One run of text (it wraps as a sentence at 320); link-standard's ::before gives it the 44px tap height. */}
      <Link
        to={guest ? viaSignup(what || category ? to : "/declutter?tab=wanted&post=1") : to}
        data-testid="declutter-wanted-link"
        className="link-standard text-ds-15 font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
      >
        <span className="font-normal text-muted-foreground">{t("decl.cantFind")}</span> {what ? t("decl.askFor", { what }) : t("decl.postWanted")}
      </Link>
    </p>
  );
}

/**
 * Browse with nothing for sale near the member at all (owner 2026-10-30, via the lead). It said "Opens soon" to the
 * owner and admins, who already HAVE Declutter, because the only live listings were test accounts' (hidden from real
 * accounts). Now the two ways forward, as the app's pill buttons: Sell something (the sell form) and, while Wanted is
 * on for the viewer (or for a guest, through sign-up), Post what you're looking for (the Wanted tab).
 */
export function NothingForSaleActions({ guest }: { guest: boolean }) {
  const wanted = useFeature("declutter_wanted");
  const { t } = useLanguage();
  // Owner 11-02 (1.0.4): the same layout as Jobs' empty Browse (EmptyStateActions): "+ Sell something", then the quiet
  // "Post what you're looking for" link. Deep audit 11-22 #11: a guest gets "Sell something" too (since 11-21 a guest
  // fills in the listing first and signs up at the end), not "Sign up to sell".
  return (
    <div data-nothing-for-sale="">
      {/* A member's own "+ Sell something" is here: the floating "+ Sell" steps aside (owner via the lead, 11-08). */}
      <HideSectionCreateFab active={!guest} />
      <EmptyStateActions
        primary={{ label: t("decl.sellSomething"), to: SELL_START_PATH }}
        secondary={guest ? { label: t("decl.postWanted"), to: viaSignup("/declutter?tab=wanted&post=1") } : wanted ? { label: t("decl.postWanted"), to: WANTED_POST_PATH } : null}
        secondaryIcon={Search}
      />
    </div>
  );
}

/** GRO-17: an item this far or closer is "near" for the line below (the widest distance choice in Filters). */
const NEAR_MILES = 50;

/** The closest item's miles, whatever is listed first (a paid bump leads the list from any distance). Null: none known. */
export function closestMiles(rows: readonly { miles?: number | null }[]): number | null {
  const known = rows.flatMap((r) => (typeof r.miles === "number" ? [r.miles] : []));
  return known.length > 0 ? Math.min(...known) : null;
}

/**
 * GRO-17: a shopper in Shreveport typed their ZIP and got 269 items, all about 200 miles away, with nothing saying that
 * none are near. With a place known, no search or filter on, and the closest item past NEAR_MILES, the page says so
 * first, with the one thing that helps: ask for what they want. The list below is unchanged (closest first).
 */
export function DeclutterNoneNear({ closest, filtered, guest }: { closest: number | null | undefined; filtered: boolean; guest: boolean }) {
  const wanted = useFeature("declutter_wanted");
  const { t } = useLanguage();
  const ask = guest ? viaSignup(WANTED_POST_PATH) : WANTED_POST_PATH;
  if (filtered || closest === null || closest === undefined || closest <= NEAR_MILES) return null;
  return (
    <div data-none-near="" role="status" className="space-y-1 rounded-2xl border border-border p-3">
      <p className="text-ds-15 font-semibold">{t("decl.noneNear.title", { miles: NEAR_MILES })}</p>
      <p className="text-ds-13 text-muted-foreground">{t("decl.noneNear.closest", { miles: Math.round(closest) })}</p>
      {(guest || wanted) && (
        <Link to={ask} data-none-near-ask="" className="link-standard inline-flex min-h-11 items-center text-ds-13 font-semibold text-foreground">
          {t("decl.postWanted")}
        </Link>
      )}
    </div>
  );
}

/**
 * DEC-032: on a phone the map replaces the list, so a search or filter that matches nothing needs the list's own ways
 * out beside "No items on the map here." (Show all, the near-spelling search, Wanted).
 */
export function MapEmptyActions({ query, category, guest, nearSearch, onNear, onClearFilters, onShowAll }: {
  query: string;
  category: string | null;
  guest: boolean;
  nearSearch: string | null;
  onNear: () => void;
  /** DBR-08: set when only the filters hide the matches. */
  onClearFilters?: () => void;
  onShowAll: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col items-center gap-2" data-map-empty-actions="">
      {nearSearch && (
        <Button type="button" size="sm" className="rounded-full" data-near-search={nearSearch} onClick={onNear}>
          {t("decl.searchInstead", { word: nearSearch })}
        </Button>
      )}
      {onClearFilters && <Button type="button" size="sm" className="rounded-full" onClick={onClearFilters}>{t("decl.clearFilters")}</Button>}
      <Button type="button" variant="outline" size="sm" className="rounded-full" data-testid="declutter-map-show-all" onClick={onShowAll}>
        {t("decl.showAll")}
      </Button>
      <WantedLink query={query} category={category} guest={guest} />
    </div>
  );
}
