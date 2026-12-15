import { useEffect } from "react";
import type { SetURLSearchParams } from "react-router-dom";
import { browseStateInParams, type BrowseState } from "@/lib/declutter/browseFilters";
import { BROWSE_URL_WAIT_MS } from "./declutterBrowseParts";

/**
 * Audit item 4 / BUY-35: Browse's search stays in the URL (no new history entry), so Back from an item finds it. A
 * short wait, so typing doesn't re-render everything that reads the route on every key. `moved` (DEC-029): once the
 * words, filters or distance change, a saved search's "new" marker leaves the URL.
 */
export function useBrowseUrlSync(params: URLSearchParams, setParams: SetURLSearchParams, state: BrowseState, moved: boolean): void {
  const { query, filters, maxMiles } = state;
  useEffect(() => {
    const t = setTimeout(() => {
      const next = browseStateInParams(params, { query, filters, maxMiles });
      if (moved) next.delete("new");
      if (next.toString() !== params.toString()) setParams(next, { replace: true, preventScrollReset: true });
    }, BROWSE_URL_WAIT_MS);
    return () => clearTimeout(t);
  }, [query, filters, maxMiles, moved, params, setParams]);
}
