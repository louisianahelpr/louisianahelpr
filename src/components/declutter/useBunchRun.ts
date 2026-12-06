// Two of Sell a bunch's hooks, split out of DeclutterBunchView.tsx for the component size ratchet (land #5149).
import { useEffect, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchMyPickupWindows, type PickupWindow } from "@/lib/declutter/api";
import { watchBunchRun, type BunchRunWatcher, type PhotoProgress } from "@/lib/declutter/bunch";

/**
 * A run outlives this screen (the back link). Coming back during one shows it and takes it over; it never starts a
 * second. Returns the watcher a new run reports to, and the ref the screen points at its own end-of-run handler.
 */
export function useBunchRunWatcher(
  userId: string | undefined,
  applyStep: BunchRunWatcher["onStep"],
  setListing: Dispatch<SetStateAction<{ done: number; total: number } | null>>,
  setPhotoProgress: Dispatch<SetStateAction<PhotoProgress | null>>,
) {
  const runDone = useRef<BunchRunWatcher["onDone"]>(() => {});
  const runStep = useRef(applyStep);
  runStep.current = applyStep;
  const watcher = useMemo<BunchRunWatcher>(() => ({
    onProgress: (done, total) => setListing({ done, total }),
    onStep: (key, patch) => runStep.current(key, patch),
    onDone: (result) => runDone.current(result),
    onPhoto: setPhotoProgress,
  }), [setListing, setPhotoProgress]);
  useEffect(() => {
    if (!userId) return;
    const running = watchBunchRun(userId, watcher);
    if (running) setListing(running);
  }, [userId, watcher, setListing]);
  return { watcher, runDone };
}

/** The seller's saved pickup times; the first load fills the on-screen times once (later edits are the seller's). */
export function useSavedBunchWindows(userId: string | undefined, setWindows: Dispatch<SetStateAction<PickupWindow[]>>) {
  const savedWindows = useQuery({ queryKey: ["declutter", "windows", userId], queryFn: () => fetchMyPickupWindows(userId!), enabled: !!userId });
  const windowsLoaded = useRef(false);
  useEffect(() => {
    const saved = savedWindows.data ?? [];
    if (windowsLoaded.current || !savedWindows.isSuccess) return;
    windowsLoaded.current = true;
    if (saved.length > 0) setWindows(saved.map((r) => ({ weekday: r.weekday, starts: r.starts_local.slice(0, 5), ends: r.ends_local.slice(0, 5) })));
  }, [savedWindows.data, savedWindows.isSuccess, setWindows]);
  return savedWindows;
}
