import { useEffect, useState } from "react";

/** The current time in ms, refreshed every `everyMs`, so a control gated on a clock appears at the right minute (DEC-219). */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
