import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type { Tab } from "@/components/job-card/activityConstants";

/**
 * useBulkDismiss — local-only "dismiss from view" mechanism for the
 * Cancelled section of Activity. Lets the user long-press a cancelled
 * row to enter selection mode and bulk-hide the noise. The dismissed
 * IDs persist in localStorage keyed by tab (FTU-0247, audit 12-03: they
 * were in sessionStorage, so hidden posts came back on the next launch).
 * These are UI-only hides, not server-side deletes; audit history must
 * remain intact.
 *
 * The hook is tab-scoped because the dismissal namespace differs
 * (posted-job ids vs. applied-application ids should never collide,
 * but they are stored separately for safety and clarity).
 */
const EMPTY: Set<string> = new Set();
const cache = new Map<string, { raw: string | null; value: Set<string> }>();
const listeners = new Map<string, Set<() => void>>();

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // private mode: nothing stored, the in-memory copy below carries the session
  }
}

function parseIds(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === "string"));
  } catch {
    return new Set(); // a damaged entry reads as nothing hidden
  }
}

/** The stored set, re-read only when the stored string changed (one Set per value, so React sees a stable snapshot). */
function snapshot(key: string): Set<string> {
  const raw = readRaw(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  const value = parseIds(raw);
  cache.set(key, { raw, value });
  return value;
}

function writeIds(key: string, update: (prev: Set<string>) => Set<string>): void {
  const next = update(snapshot(key));
  try {
    localStorage.setItem(key, JSON.stringify([...next]));
  } catch {
    /* private mode / quota: the cache below still holds it for this session */
  }
  cache.set(key, { raw: readRaw(key), value: next });
  for (const l of listeners.get(key) ?? []) l();
}

function subscribe(key: string, cb: () => void): () => void {
  const set = listeners.get(key) ?? new Set<() => void>();
  set.add(cb);
  listeners.set(key, set);
  return () => {
    set.delete(cb);
  };
}

/**
 * FTU-0247 (review 12-03): the hidden ids, shared by every reader of a tab. The posts header's Cancelled count
 * (JobListPage) reads the same set the list hides by, so hiding a post drops it from the count too.
 */
export function useDismissedIds(tab: Tab): Set<string> {
  const key = `activity:dismissed:${tab}`;
  const sub = useCallback((cb: () => void) => subscribe(key, cb), [key]);
  return useSyncExternalStore(sub, () => snapshot(key), () => EMPTY);
}

export function useBulkDismiss(tab: Tab) {
  const storageKey = `activity:dismissed:${tab}`;
  const dismissed = useDismissedIds(tab);
  const setDismissed = useCallback((update: (prev: Set<string>) => Set<string>) => writeIds(storageKey, update), [storageKey]);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const enterSelectionMode = useCallback((seedId?: string) => {
    setSelectionMode(true);
    if (seedId) {
      setSelected(new Set([seedId]));
    }
  }, []);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelected(new Set());
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const dismissIds = useCallback((ids: string[]) => {
    setDismissed((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
  }, [setDismissed]);

  const dismissSelected = useCallback(() => {
    dismissIds([...selected]);
    exitSelectionMode();
  }, [dismissIds, selected, exitSelectionMode]);

  const undismissIds = useCallback((ids: string[]) => {
    setDismissed((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, [setDismissed]);

  const undismissAll = useCallback(() => {
    setDismissed(() => new Set());
  }, [setDismissed]);

  // Filter helper — returns the items that have NOT been dismissed.
  const filterDismissed = useCallback(
    <T extends { id: string }>(items: T[]): T[] =>
      items.filter((i) => !dismissed.has(i.id)),
    [dismissed],
  );

  const stats = useMemo(
    () => ({ dismissedCount: dismissed.size, selectedCount: selected.size }),
    [dismissed, selected],
  );

  return {
    dismissed,
    selected,
    selectionMode,
    enterSelectionMode,
    exitSelectionMode,
    toggleSelected,
    dismissSelected,
    dismissIds,
    undismissIds,
    undismissAll,
    filterDismissed,
    stats,
  };
}
