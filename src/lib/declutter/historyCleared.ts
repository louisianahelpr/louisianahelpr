/**
 * FTUD-271 (first-time-user audit 12-11): Selling history can be cleared. Clearing hides the rows the seller sees now;
 * a row that lands later shows again. Kept on the device (safeStorage, the helpr_ prefix is mirrored to Preferences so
 * WebKit eviction does not bring them back), per account. Nothing on the server changes: a taken-down listing stays
 * the seller's, and its notices and records are untouched.
 */
import { useCallback, useState } from "react";
import { safeStorage } from "@/lib/safeStorage";

const key = (userId: string) => `helpr_decl_hist_cleared_${userId}`;

/** The row ids this account cleared on this device. A broken or missing value is an empty set. */
export function readClearedHistory(userId: string): Set<string> {
  if (!userId) return new Set();
  try {
    const raw = JSON.parse(safeStorage.getItem(key(userId)) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    // a stored value we cannot read is treated as nothing cleared: every row shows, nothing is lost
    return new Set();
  }
}

export function writeClearedHistory(userId: string, ids: Iterable<string>): void {
  if (!userId) return;
  safeStorage.setItem(key(userId), JSON.stringify([...new Set(ids)]));
}

/** The cleared ids and a clear(ids) that adds to them. */
export function useClearedHistory(userId: string): { cleared: Set<string>; clear: (ids: string[]) => void } {
  const [cleared, setCleared] = useState(() => readClearedHistory(userId));
  const clear = useCallback((ids: string[]) => {
    const next = new Set([...readClearedHistory(userId), ...ids]);
    writeClearedHistory(userId, next);
    setCleared(next);
  }, [userId]);
  return { cleared, clear };
}
