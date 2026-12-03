import { useEffect } from "react";
import { persistOptions } from "@/lib/queryPersister";
import { queryClient } from "@/lib/queryClient";
import type { QueryClient } from "@tanstack/react-query";

/**
 * FTU-1762 (audit 12-03, seen live twice): a copy restored from IndexedDB is from an EARLIER visit, so it is never
 * fresh. Restored with its old `dataUpdatedAt`, a copy under 60 s old counted as fresh (the default staleTime), so a
 * screen that mounted after the restore showed it and never refetched: a giver's "Requests (0)" after Pick, and a
 * seller's "Answer 1 question" after answering, both still there after a reload. Every query whose data predates this
 * page load is marked stale, so its screen shows the copy at once and refetches on mount, as the persister promises.
 * A query this page already fetched is newer than the copy and keeps its data (hydrate never overwrites it).
 */
export function markRestoredQueriesStale(client: QueryClient, loadedAt: number): void {
  // cancelRefetch false: a screen already fetching keeps its request (its answer is newer than the copy anyway).
  void client.invalidateQueries(
    { predicate: (q) => q.state.data !== undefined && q.state.dataUpdatedAt < loadedAt, refetchType: "active" },
    { cancelRefetch: false },
  );
}

/** When this page load started (ms since epoch): anything older came from the persisted copy. */
const pageLoadedAt = (): number => (typeof performance !== "undefined" && performance.timeOrigin ? performance.timeOrigin : Date.now());

/**
 * Kicks off React Query cache hydration from IndexedDB AFTER first paint.
 *
 * The standard `PersistQueryClientProvider` wraps children in an
 * `IsRestoringProvider` that flips `isRestoring: true` until the async IDB
 * read finishes — that pauses every `useQuery` on the page (they sit at
 * `isLoading: true`) and effectively delays the *data* on first paint by
 * ~200-800ms even though the layout renders. By calling
 * `persistQueryClient` ourselves from a post-mount effect, queries fire
 * against the network immediately; cached entries fold in silently once
 * IDB finishes restoring. The worst case is a one-paint flicker on a
 * route that had cached data — still much better than a stalled spinner.
 *
 * The import is dynamic so the persist-client chunk (~3KB + idb-keyval)
 * stays off the entry bundle alongside the persister itself.
 */
const QueryCacheHydrator = () => {
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const { persistQueryClient } = await import(
          "@tanstack/react-query-persist-client"
        );
        if (cancelled) return;
        const [unsub, restored] = persistQueryClient({
          queryClient,
          ...persistOptions,
        });
        unsubscribe = unsub;
        await restored;
        if (!cancelled) markRestoredQueriesStale(queryClient, pageLoadedAt());
      } catch {
        /* persistence is best-effort — never break the app */
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);
  return null;
};

export default QueryCacheHydrator;
