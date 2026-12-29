/**
 * The signed-in member's own profile row, from the read every signed-in page already makes (useCurrentUser, one React
 * Query entry), for code that runs outside React. main.tsx asked the server for `is_seed` on its own on every page load
 * (slow-network 52480768653: 10 reads over 12 tests, beside 11 of the whole row; request budgets, 2026-12-29).
 *
 * Resolves with the row, or null when no page has read it within `capMs` (the caller then reads for itself).
 */
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";

const CAP_MS = 10_000;
type Row = { is_seed?: boolean | null };

export function signedInProfileRow(userId: string, capMs = CAP_MS): Promise<Row | null> {
  const key = queryKeys.currentUser.byId(userId);
  const now = () => queryClient.getQueryData<{ profile?: Row | null }>(key)?.profile ?? null;
  const row = now();
  if (row) return Promise.resolve(row);
  return new Promise((resolve) => {
    const finish = (r: Row | null) => {
      clearTimeout(cap);
      stop();
      resolve(r);
    };
    const cap = setTimeout(() => finish(null), capMs);
    const stop = queryClient.getQueryCache().subscribe(() => {
      const r = now();
      if (r) finish(r);
    });
  });
}
