/**
 * JOB-259: the one en-route location watch, held OUTSIDE any screen.
 *
 * The watch used to live in an effect of the Helpr's open job card, so opening Messages, Maps from another page, or any
 * other tab in the app unmounted the card and stopped it, while the poster's map kept its live pulse. The watch now
 * belongs to the tracking row, not the card: the card asks for it (useEnRouteWatch) and, once EnRouteWatchMount runs
 * at the app's root, it goes on until the row leaves "on_the_way" or the job leaves the Helpr.
 *
 * Imports enRouteLocation, so only lazy chunks may import this file (bootReach.test.ts).
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { startEnRouteWatch, whenAppReturns, type EnRouteMode, type EnRouteWatchHandle } from "@/lib/enRouteLocation";

type EnRouteFix = { lat: number; lng: number; at: number };
type EnRouteWatch = { jobId: string; mode: EnRouteMode | null; lastFix: EnRouteFix | null; startedAt: number };
type Entry = { state: EnRouteWatch; holders: number; handle: EnRouteWatchHandle | null; stopReturn: (() => void) | null; run: number };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let ids: readonly string[] = [];
/** True while the app-root watcher is mounted: a watch then outlives the card that started it. */
let appKeeps = false;

function changed() {
  ids = [...entries.keys()];
  for (const l of [...listeners]) l();
}

export function subscribeEnRouteWatches(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
export const liveEnRouteWatchIds = (): readonly string[] => ids;
export const enRouteWatchState = (trackingId: string | null): EnRouteWatch | null =>
  (trackingId ? entries.get(trackingId)?.state : null) ?? null;

function sendPosition(trackingId: string, p: { lat: number; lng: number; at: number }) {
  // No unwrapMutation on purpose: a best-effort refresh, and a zero-row result just means the job moved on. The
  // callback may run while the app is suspended-but-executing and must not block the watch.
  //
  // The `.then()` is what makes it fire at all: a PostgrestBuilder is a lazy thenable that issues its fetch inside
  // then(), so a bare `void supabase.from(...).update(...)` sent NOTHING and the poster's map held an old point.
  void supabase
    .from("job_tracking")
    .update({ latitude: p.lat, longitude: p.lng, updated_at: new Date(p.at).toISOString() })
    .eq("id", trackingId)
    .then(({ error }) => {
      if (error) report(error, { severity: "warning", tags: { source: "JobTracking.enRoutePosition" } });
    });
}

function start(trackingId: string, entry: Entry) {
  entry.handle?.stop();
  entry.stopReturn?.();
  entry.stopReturn = null;
  entry.run += 1;
  const run = entry.run;
  const live = () => entries.get(trackingId) === entry && entry.run === run;
  entry.handle = startEnRouteWatch({
    onMode: (mode) => {
      if (!live()) return;
      entry.state = { ...entry.state, mode };
      // JOB-256: while Location is denied, coming back to the app (from the phone's settings, most likely) starts the
      // watch again, the same as tapping "Try again".
      if (mode === "denied") entry.stopReturn ??= whenAppReturns(() => retryEnRouteWatch(trackingId));
      else { entry.stopReturn?.(); entry.stopReturn = null; }
      changed();
    },
    onPosition: (p) => {
      if (!live()) return;
      entry.state = { ...entry.state, lastFix: { lat: p.lat, lng: p.lng, at: Date.now() } };
      sendPosition(trackingId, p);
    },
  });
}

/** Start the row's watch, or join the one already running. Returns the release. */
export function acquireEnRouteWatch(trackingId: string, jobId: string): () => void {
  let entry = entries.get(trackingId);
  if (!entry) {
    entry = { state: { jobId, mode: null, lastFix: null, startedAt: Date.now() }, holders: 0, handle: null, stopReturn: null, run: 0 };
    entries.set(trackingId, entry);
    start(trackingId, entry);
    changed();
  }
  const held = entry;
  held.holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    held.holders -= 1;
    if (held.holders <= 0 && !appKeeps && entries.get(trackingId) === held) endEnRouteWatch(trackingId);
  };
}

/** The row is no longer "on the way", or the job left the Helpr: stop it for everyone. */
export function endEnRouteWatch(trackingId: string): void {
  const entry = entries.get(trackingId);
  if (!entry) return;
  entries.delete(trackingId);
  entry.handle?.stop();
  entry.stopReturn?.();
  changed();
}

/** End it only when no open card is holding it (the card may have set "on the way" a moment before the server row says so). */
export function endUnheldEnRouteWatch(trackingId: string): void {
  if ((entries.get(trackingId)?.holders ?? 1) <= 0) endEnRouteWatch(trackingId);
}

export function retryEnRouteWatch(trackingId: string): void {
  const entry = entries.get(trackingId);
  if (!entry) return;
  entry.state = { ...entry.state, mode: null };
  start(trackingId, entry);
  changed();
}

/** Called by the app-root watcher. The returned stop (sign-out) ends every watch no card is holding. */
export function keepEnRouteWatchesAcrossPages(): () => void {
  appKeeps = true;
  return () => {
    appKeeps = false;
    for (const id of [...entries.keys()]) endUnheldEnRouteWatch(id);
  };
}

/** The open card's side: hold the row's watch while `active`; end it when the row or the job has moved on. */
export function useEnRouteWatch(trackingId: string | null, jobId: string, active: boolean) {
  useEffect(() => {
    if (!trackingId) return;
    if (!active) { endEnRouteWatch(trackingId); return; }
    return acquireEnRouteWatch(trackingId, jobId);
  }, [trackingId, jobId, active]);
  const mode = useSyncExternalStore(subscribeEnRouteWatches, () => (active ? enRouteWatchState(trackingId)?.mode ?? null : null));
  const retry = useCallback(() => { if (trackingId) retryEnRouteWatch(trackingId); }, [trackingId]);
  return { mode, retry };
}
