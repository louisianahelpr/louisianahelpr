import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { wordInLang } from "@/lib/i18n/inLang";
import { queryKeys } from "@/lib/queryKeys";
import { report } from "@/lib/errorLogger";

/** JOB-251: on Schedule's picked day, marks that one day off (or takes it back). Weekly hours are not touched. */
export function DayOffToggle({ userId, date, isOff }: { userId: string; date: string; isOff: boolean }) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);

  const toggle = async () => {
    setSaving(true);
    const key = queryKeys.dashboard.daysOff(userId);
    try {
      const { error } = await supabase.rpc("set_day_off", { p_date: date, p_off: !isOff });
      if (error) throw error;
      // A read already on its way would put the old answer back.
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<string[]>(key, (prev = []) =>
        isOff ? prev.filter((d) => d !== date) : [...prev.filter((d) => d !== date), date].sort());
      hapticSuccess();
    } catch (error) {
      hapticError();
      report(error, { severity: "warning", tags: { source: "DayOffToggle.setDayOff" } });
      toast.error(wordInLang("sch.dayOffFailed", "We couldn't save that day. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5" data-schedule-day-off="">
      {isOff && (
        <p className="font-sans text-ds-14" style={{ color: "hsl(var(--ink-deep) / 0.85)" }}>
          {wordInLang("sch.dayOffNote", "You marked this day as not available. Your weekly hours stay the same.")}
        </p>
      )}
      <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void toggle()}>
        {isOff ? <CalendarCheck className="w-4 h-4 shrink-0" aria-hidden /> : <CalendarOff className="w-4 h-4 shrink-0" aria-hidden />}
        {isOff ? wordInLang("sch.dayOffUndo", "I'm available this day") : wordInLang("sch.dayOffSet", "I'm not available this day")}
      </Button>
    </div>
  );
}
