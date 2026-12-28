/**
 * Browse's "where from": the origin its miles count from, and the ZIP or town box (above the grid, in Filters > Distance,
 * and "Show items near ..." under a search that names a place). One lookup for all of them (src/lib/louisianaPlace.ts),
 * remembered for the visit (useTypedPlace.ts). DBR-03, DBR-04, DBR-11, audit 12-27.
 */
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { LouisianaPlace } from "@/lib/louisianaPlace";
import { loadModule, untilReload } from "@/lib/loadModule";
import { setTypedPlace } from "@/lib/typedPlace";
import { savedNearFromParams } from "@/lib/declutter/browseFilters";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import { useShoppingOrigin } from "./useTypedPlace";

/** The lookup loads on the first use, off Browse's first screen (Q178). */
const lookup = () => loadModule(() => import("@/lib/louisianaPlace")).then((m) => m ?? untilReload());
/** Whether what was typed was a ZIP code, for the right words when it is not found. */
const typedZip = (text: string) => /\d{5}(-\d{4})?$/.test(text.trim());

export function useBrowsePlace(params: URLSearchParams, onPlaced: () => void) {
  const { t } = useLanguage();
  // A saved search's own place (`near=`) leads until the member types another one.
  const [nearDropped, setNearDropped] = useState(false);
  const ask = useShoppingOrigin(nearDropped ? null : savedNearFromParams(params)); // DEC-010
  const latest = useRef(0);
  const nearPlace = (place: LouisianaPlace) => {
    setNearDropped(true);
    setTypedPlace(place);
    onPlaced();
  };
  const goToPlace = (text: string) => {
    const mine = ++latest.current;
    void lookup().then((m) => m.findPlace(text)).then((place) => {
      if (mine !== latest.current) return; // a newer place was typed meanwhile
      if (!place) return void toast.error(t(typedZip(text) ? "decl.zipNotFound" : "decl.place.notFound"));
      nearPlace(place);
    }, (err: unknown) => {
      console.warn("[declutter] place lookup failed", err);
      if (mine === latest.current) toast.error(t(typedZip(text) ? "decl.zipLookupFailed" : "decl.place.lookupFailed"));
    });
  };
  return { ask, nearPlace, goToPlace, nearDropped };
}

/** The town a search names, while `on` (it found nothing): Browse offers "Show items near Houma" (FTUD-31). */
export function useTownInSearch(query: string, on: boolean): LouisianaPlace | null {
  const [found, setFound] = useState<{ query: string; town: LouisianaPlace | null } | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    lookup().then((m) => m.findTown(query)).then((town) => { if (alive) setFound({ query, town }); }, (err: unknown) => {
      // The offer is an extra: without it the empty state still says what to do.
      console.warn("[declutter] town lookup failed", err);
    });
    return () => { alive = false; };
  }, [query, on]);
  return on && found?.query === query ? found.town : null;
}
