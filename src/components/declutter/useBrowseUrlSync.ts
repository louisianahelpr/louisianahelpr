import { useEffect, useRef } from "react";
import { useLocation, useNavigationType, type SetURLSearchParams } from "react-router-dom";
import { browseStateFromParams, browseStateInParams, type BrowseState } from "@/lib/declutter/browseFilters";
import { BROWSE_URL_WAIT_MS } from "./declutterBrowseParts";

/**
 * Audit item 4 / BUY-35: Browse's search stays in the URL (no new history entry), so Back from an item finds it. A
 * short wait, so typing doesn't re-render everything that reads the route on every key. `moved` (DEC-029): once the
 * words, filters or distance change, a saved search's "new" marker leaves the URL. `nearDropped`: so does its place, once
 * the member types another one.
 *
 * DBR-07 (audit 12-27): Back can also land on an entry of this same page (the one Filters was opened from,
 * useFiltersSheetEntry), so the screen then takes that entry's search. The entry's own state is kept on a write, or the
 * Filters step would be lost with the first filter picked. Returns the address's search as it should be now, so a step
 * taken inside the short wait (opening Filters) can write it first.
 */
export function useBrowseUrlSync(params: URLSearchParams, setParams: SetURLSearchParams, state: BrowseState, moved: boolean, nearDropped: boolean, show: (s: BrowseState) => void): string {
  const { query, filters, maxMiles } = state;
  const location = useLocation();
  const type = useNavigationType();
  const now = useRef({ state, show });
  now.current = { state, show };
  const seen = useRef(location.key);
  useEffect(() => {
    if (seen.current === location.key) return;
    seen.current = location.key;
    if (type !== "POP") return;
    const there = browseStateFromParams(new URLSearchParams(location.search));
    if (JSON.stringify(there) !== JSON.stringify(now.current.state)) now.current.show(there);
  }, [location, type]);
  const entryState = useRef(location.state as unknown);
  entryState.current = location.state;
  const next = browseStateInParams(params, { query, filters, maxMiles });
  if (moved) next.delete("new");
  if (nearDropped) next.delete("near");
  const search = next.toString();
  useEffect(() => {
    const t = setTimeout(() => {
      if (search !== params.toString()) setParams(new URLSearchParams(search), { replace: true, preventScrollReset: true, state: entryState.current });
    }, BROWSE_URL_WAIT_MS);
    return () => clearTimeout(t);
  }, [search, params, setParams]);
  return search;
}
