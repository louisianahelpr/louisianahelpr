/**
 * Work kept on this device while a seller lists, for Sell a bunch (useBunchSaved) and one item (useSellSaved): one
 * write at a time, a short delay after each change, a save when the screen goes, what was saved brought back once for
 * this member before anything is saved over it, and the browser's own "leave this page?" while there is work.
 *
 * The caller says what a snapshot means: `plan` turns it into the photos and the small record to keep (null: nothing to
 * keep, so everything saved goes). Photos are written once each, so typing rewrites only the small record.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { BunchPhoto } from "@/lib/declutter/bunch";
import type { DeviceStore, SavedPhotos } from "@/lib/declutter/bunchSaved";

const SAVE_DELAY_MS = 400;

export function useDeviceSaved<S, M extends SavedPhotos>({ store, userId, snapshot, watch, plan, restore, warn, notSaved }: {
  store: DeviceStore<M>;
  userId: string | undefined;
  snapshot: S;
  /** The snapshot's own fields, never its identity: a view builds a new object each render. */
  watch: readonly unknown[];
  plan: (s: S) => { photos: BunchPhoto[]; meta: Omit<M, keyof SavedPhotos> } | null;
  /** Resolving `"hold"` keeps every save off until `release()`: the caller is still asking what to bring back. */
  restore: (found: { saved: M; photos: BunchPhoto[] }, stale: () => boolean) => void | "hold" | Promise<void | "hold">;
  /** Warn before the tab closes. */
  warn: boolean;
  /** Said on the screen when a write fails; the work on screen is untouched. */
  notSaved: string;
}) {
  const [note, setNote] = useState<string | null>(null);
  // FTU-0141 (fix queue 12-03 Q1-14 review): the read for this member finished and found nothing kept on this device
  // (a sign-up confirmed in another browser lands here with the listing still in the first one).
  const [nothingKept, setNothingKept] = useState(false);
  const ready = useRef(false);
  // Deep audit 11-22 #52: while the caller asks what to bring back, nothing saves (an empty form's save cleared the kept work).
  const held = useRef(false);
  const latest = useRef(snapshot);
  const onDisk = useRef(new Set<string>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const planNow = useRef(plan);
  planNow.current = plan;
  const restoreNow = useRef(restore);
  restoreNow.current = restore;

  /** One write at a time, in order; a failure says so on the screen. */
  const enqueue = useCallback((write: () => Promise<void>) => {
    queue.current = queue.current.then(write).then(() => setNote(null)).catch((err: unknown) => {
      console.warn("[declutter] could not save the work on this device", err);
      setNote(notSaved);
    });
    return queue.current;
  }, [notSaved]);

  const clearSaved = useCallback(() => enqueue(async () => {
    await store.clearNow();
    onDisk.current.clear();
  }), [enqueue, store]);

  /** Saves now; the promise settles once the write is done (a guest's sign-up waits for it, guestSellDraft.ts). */
  const flush = useCallback((): Promise<void> => {
    if (!ready.current || held.current || !userId) return Promise.resolve();
    return enqueue(async () => {
      const p = planNow.current(latest.current);
      if (!p) {
        await store.clearNow();
        onDisk.current.clear();
        return;
      }
      const keepKeys = new Set(p.photos.map((x) => x.key));
      // LEAD-BUNCH-34-SLOW (owner 10-31: "every time you close the website you lose what you did"): the small record
      // lists only photos already on the device and is written after EACH new photo, so a page closed while 34 full
      // photos are still being written keeps every one written so far. Before, it was written once, after all of them.
      const saveMeta = () => store.saveMeta({
        ...p.meta,
        userId,
        savedAt: Date.now(),
        photos: p.photos.filter((x) => onDisk.current.has(x.key)).map((x) => ({ key: x.key, name: x.file.name, type: x.file.type })),
      } as M);
      for (const x of p.photos) {
        if (onDisk.current.has(x.key)) continue;
        await store.savePhoto(x);
        onDisk.current.add(x.key);
        await saveMeta();
      }
      for (const k of [...onDisk.current]) {
        if (keepKeys.has(k)) continue;
        await store.removePhoto(k);
        onDisk.current.delete(k);
      }
      await saveMeta();
    });
  }, [enqueue, store, userId]);

  // Bring back what was saved, once for this member, before anything is saved over it.
  useEffect(() => {
    if (!userId) return;
    let stale = false;
    setNothingKept(false);
    void (async () => {
      try {
        const found = await store.load(userId);
        if (!stale && !found) setNothingKept(true);
        if (stale || !found) return;
        // All of them: a photo the caller leaves out is on disk, so the next save removes it.
        found.photos.forEach((p) => onDisk.current.add(p.key));
        if ((await restoreNow.current(found, () => stale)) === "hold") held.current = true;
      } catch (err) {
        // No storage (private mode, blocked site data): the page still works; the first save says so if it fails too.
        console.warn("[declutter] could not read saved work", err);
      } finally {
        if (!stale) ready.current = true;
      }
    })();
    return () => {
      stale = true;
    };
  }, [userId, store]);

  useEffect(() => {
    latest.current = snapshot;
    const t = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(t);
  }, [...watch, flush]);
  // Leaving the screen saves what the delay had not reached yet.
  useEffect(() => () => void flush(), [flush]);
  // LEAD-BUNCH-DRAFT-KEEP (owner 10-31): a full page load (shake-to-report sets window.location) or the app going to
  // the background runs no React cleanup and can stop the delay's timer, so the page going away saves at once.
  useEffect(() => {
    const now = () => void flush();
    const hidden = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [flush]);

  // A closing tab: the browser's own "leave this page?". Saved work comes back; a run in progress stops, so it warns.
  useEffect(() => {
    if (!warn) return;
    const warnNow = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warnNow);
    return () => window.removeEventListener("beforeunload", warnNow);
  }, [warn]);

  /** The caller answered: saving goes on from what is on screen now. */
  const release = useCallback(() => {
    held.current = false;
  }, []);

  return { note, flush, latest, clearSaved, release, nothingKept };
}
