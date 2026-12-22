import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { queryKeys } from "@/lib/queryKeys";
import { unwrap } from "@/lib/supabaseResult";
import { todayLocalISO } from "@/lib/dateUtils";

/**
 * JOB-251: the days (YYYY-MM-DD, today onward) the member marked "I'm not available this day" on Schedule
 * (`set_day_off`). Read apart from the weekly hours on purpose: every weekly reader filters
 * `specific_date IS NULL`, and "has this Helpr saved hours" counts those rows only.
 */
export function useDaysOff(userId: string | undefined | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.dashboard.daysOff(userId),
    enabled: enabled && !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<string[]> => {
      const res = await supabase
        .from("helper_availability")
        .select("specific_date")
        .eq("helper_id", userId!)
        .eq("is_available", false)
        .gte("specific_date", todayLocalISO())
        .order("specific_date")
        .limit(400);
      if (res.error) report(res.error, { severity: "warning", tags: { source: "useDaysOff" } });
      const rows = unwrap(res);
      return (rows ?? []).flatMap((r) => (r.specific_date ? [r.specific_date] : []));
    },
  });
}
