import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type { Tab } from "@/components/job-card/activityConstants";

/**
 * useBulkDismiss: hiding finished cards (Done, Cancelled, Not picked) from Jobs > Posted and Jobs > Working.
 * The hidden JOB ids sit in localStorage per tab, so a hide is instant and offline works, and the tab's list keeps
 * them in step with the account (hiddenCardsSync, JOB-211: they were one browser's only). A hide never deletes
 * anything and changes nothing for the other side.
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

/** The stored hidden job ids of a tab, outside React (hiddenCardsSync). */
export const readHiddenIds = (tab: Tab): Set<string> => snapshot(`activity:dismissed:${tab}`);
/** Replace a tab's hidden job ids and redraw every reader (hiddenCardsSync, with what the account holds). */
export const setHiddenIds = (tab: Tab, ids: Iterable<string>): void => writeIds(`activity:dismissed:${tab}`, () => new Set(ids));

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
    stats,
  };
}
