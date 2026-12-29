import { useEffect, useRef } from "react";
import { weekWindowEnd } from "@/lib/jobDateWindow";

/**
 * The window follows the first day: picking another day on the strip moves the whole week with it (LogisticsSection).
 * JPO-11: with Get quotes picked (`forQuotes`) the week is kept, so the quote step can ask which one day; it used to be
 * dropped here and the first day, often tomorrow, went out alone with no word. Picking a day on the strip answers it.
 * W-ANYDAY (walk 12-29): Repeats or a crew has no week, so it is put aside there; going back to One-time brings it back.
 * It came back as the first day alone, with no word. Not once a set time was chosen for it meanwhile (`flexible` off).
 */
export function useWeekWindowFollowsDay(dateNeeded: string, dateWindowEnd: string | null | undefined, windowOk: boolean, setDateWindowEnd: ((v: string | null) => void) | undefined, forQuotes = false, flexible = true): void {
  const putAside = useRef(false);
  useEffect(() => {
    if (forQuotes) {
      if (dateWindowEnd && dateNeeded && dateWindowEnd !== weekWindowEnd(dateNeeded)) setDateWindowEnd?.(null);
      return;
    }
    if (dateWindowEnd && dateNeeded && dateWindowEnd !== weekWindowEnd(dateNeeded)) setDateWindowEnd?.(weekWindowEnd(dateNeeded));
    if (dateWindowEnd && !windowOk) {
      putAside.current = true;
      setDateWindowEnd?.(null);
    } else if (windowOk && putAside.current) {
      putAside.current = false;
      if (!dateWindowEnd && dateNeeded && flexible) setDateWindowEnd?.(weekWindowEnd(dateNeeded));
    }
  }, [dateNeeded, dateWindowEnd, windowOk, setDateWindowEnd, forQuotes, flexible]);
}
