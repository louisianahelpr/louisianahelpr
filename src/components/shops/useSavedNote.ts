/**
 * SHO-039 (deep audit 12-03): Edit my shop's sections that save on their own said "Questions saved." and "Pickup
 * address saved." with toast.success, which the toast policy (src/lib/toastPolicy.ts) never shows, so a real save
 * looked like nothing happened. The section shows the words under its own button (role="status") for 4 seconds.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const SAVED_NOTE_MS = 4000;

export function useSavedNote(): [string | null, (words: string) => void] {
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const show = useCallback((words: string) => {
    if (timer.current) clearTimeout(timer.current);
    setNote(words);
    timer.current = setTimeout(() => setNote(null), SAVED_NOTE_MS);
  }, []);
  return [note, show];
}
