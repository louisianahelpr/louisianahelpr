import { useCallback, useEffect, useMemo, useState } from "react";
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
export function useBulkDismiss(tab: Tab) {
  const storageKey = `activity:dismissed:${tab}`;
  const [dismissed, setDismissed] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.filter((v): v is string => typeof v === "string"));
    } catch {
      return new Set();
    }
  });

  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...dismissed]));
    } catch {
      /* private mode / quota — ignore */
    }
  }, [dismissed, storageKey]);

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
  }, []);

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
  }, []);

  const undismissAll = useCallback(() => {
    setDismissed(new Set());
  }, []);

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
