import { useEffect } from "react";
import { weekWindowEnd } from "@/lib/jobDateWindow";

/** The window follows the first day: picking another day on the strip moves the whole week with it (LogisticsSection). */
export function useWeekWindowFollowsDay(dateNeeded: string, dateWindowEnd: string | null | undefined, windowOk: boolean, setDateWindowEnd: ((v: string | null) => void) | undefined): void {
  useEffect(() => {
    if (dateWindowEnd && dateNeeded && dateWindowEnd !== weekWindowEnd(dateNeeded)) setDateWindowEnd?.(weekWindowEnd(dateNeeded));
    if (dateWindowEnd && !windowOk) setDateWindowEnd?.(null);
  }, [dateNeeded, dateWindowEnd, windowOk, setDateWindowEnd]);
}
