/**
 * ERR-02 (Q2902): the state of a query ANOTHER component reads, from the cache, without becoming one of its observers.
 *
 * useQuery({ queryKey, queryFn: skipToken }) looks like "just watch the cache", but React Query keeps ONE set of options
 * per key: the last observer to render writes its own queryFn over the shared query's. The next refetch or invalidate
 * then has no reader and the owner's screen turns into its error state ("Missing queryFn": Selling's "We couldn't check
 * your haul-aways" after a haul-away choice was turned on). This subscribes to the cache instead, so it can never
 * change how the query is read. It never fetches; undefined until the owner has started the read.
 * Guard: src/test/peekQueryKeepsTheReader.test.tsx.
 */
import { useCallback, useSyncExternalStore } from "react";
import { notifyManager, useQueryClient, type QueryKey, type QueryState } from "@tanstack/react-query";

export function usePeekQuery<T>(queryKey: QueryKey): QueryState<T> | undefined {
  const qc = useQueryClient();
  // batchCalls: the cache tells its subscribers while other components render, so the re-render waits its turn.
  const subscribe = useCallback((changed: () => void) => qc.getQueryCache().subscribe(notifyManager.batchCalls(changed)), [qc]);
  const read = () => qc.getQueryState<T>(queryKey);
  return useSyncExternalStore(subscribe, read, read);
}
