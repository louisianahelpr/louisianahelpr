import { useEffect } from "react";
import { weekWindowEnd } from "@/lib/jobDateWindow";

/**
 * The window follows the first day: picking another day on the strip moves the whole week with it (LogisticsSection).
 * JPO-11: with Get quotes picked (`forQuotes`) the week is kept, so the quote step can ask which one day; it used to be
 * dropped here and the first day, often tomorrow, went out alone with no word. Picking a day on the strip answers it.
 */
export function useWeekWindowFollowsDay(dateNeeded: string, dateWindowEnd: string | null | undefined, windowOk: boolean, setDateWindowEnd: ((v: string | null) => void) | undefined, forQuotes = false): void {
  useEffect(() => {
    if (forQuotes) {
      if (dateWindowEnd && dateNeeded && dateWindowEnd !== weekWindowEnd(dateNeeded)) setDateWindowEnd?.(null);
      return;
    }
    if (dateWindowEnd && dateNeeded && dateWindowEnd !== weekWindowEnd(dateNeeded)) setDateWindowEnd?.(weekWindowEnd(dateNeeded));
    if (dateWindowEnd && !windowOk) setDateWindowEnd?.(null);
  }, [dateNeeded, dateWindowEnd, windowOk, setDateWindowEnd, forQuotes]);
}
