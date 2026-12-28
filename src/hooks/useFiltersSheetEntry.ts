import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { KEEP_PAGE } from "@/lib/keepPage";

const MARK = "jobsFiltersSheet";
const stateObject = (state: unknown): Record<string, unknown> =>
  state && typeof state === "object" ? (state as Record<string, unknown>) : {};
// From the clock, not 0: a refresh keeps the entry's mark, and a second sheet numbered 1 again took that old entry for its
// own, so Back left the sheet open (DBR-07, seen in a browser 12-28).
let opened = Date.now();

/**
 * JFI-02: Back closes the Filters sheet instead of leaving Jobs. Opening it adds one history entry; Back pops that entry
 * (the list goes back to the filters it had) and the sheet closes. Closed any other way, the entry is taken off again
 * when nothing was picked; when something was, it stays, so Back undoes that visit to Filters in one step. It cannot be
 * popped then: the entry under it still names the old filters.
 *
 * `view` is every filter's value as one string (useDashboardFilters' filterKey). `search`: for a screen that writes its
 * address after a short wait (Declutter), the search it is about to write; Jobs writes at once and passes none.
 */
export function useFiltersSheetEntry(open: boolean, view: string, close: () => void, search?: string): void {
  const location = useLocation();
  const navigate = useNavigate();
  const now = useRef({ location, navigate, view, close, search });
  now.current = { location, navigate, view, close, search };
  const entry = useRef<{ id: number; view: string; landed: boolean } | null>(null);

  useEffect(() => {
    const { location: at, navigate: go, view: shown, search: due } = now.current;
    const mine = entry.current;
    if (open && !mine) {
      const id = ++opened;
      entry.current = { id, view: shown, landed: false };
      // A search typed a moment ago is not in the address yet: write it to the entry under this one first, or stepping back
      // to that entry would bring the older search back.
      const late = due !== undefined && due !== new URLSearchParams(at.search).toString();
      const to = { pathname: at.pathname, search: late ? (due ? `?${due}` : "") : at.search, hash: at.hash };
      if (late) go(to, { replace: true, state: at.state });
      go(to, { state: { ...stateObject(at.state), [MARK]: id, [KEEP_PAGE]: true } });
    } else if (!open && mine) {
      entry.current = null;
      if (stateObject(at.state)[MARK] === mine.id && shown === mine.view) go(-1);
    }
  }, [open]);

  useEffect(() => {
    const mine = entry.current;
    if (!mine) return;
    if (stateObject(location.state)[MARK] === mine.id) {
      mine.landed = true;
    } else if (mine.landed) {
      entry.current = null;
      now.current.close();
    }
  }, [location]);
}
