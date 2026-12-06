import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import "@/lib/i18n/enHome";
import { t as tr } from "@/lib/i18n/language";

/** Notifications at the New job alerts row (FTU-0487), for the rest of the alert settings. */
export const JOB_ALERTS_PATH = "/profile?tab=notifications&show=job-alerts";

/** FTU-0101: the two columns "Turn on" writes. The upsert leaves every other preference as the member set it. */
export const JOB_ALERTS_ON = { job_matches: true, email_job_matches: true } as const;

/**
 * FTU-0101 (fix queue 1203): Home's "Get told about new jobs nearby" card, shown only while job alerts are off on both
 * channels. "Turn on" turns them on right here, in one tap (it used to open the settings page and leave the member to
 * find and flip the switches), says so, and Home's read is refreshed so the card goes away. "More settings" still opens
 * the alert row in Notifications. The write is checked (unwrapMutation): a write that saved nothing is a failure, never
 * a success toast. The toaster and the write helper load on tap, off Home's first paint. The app's one QueryClient
 * (App.tsx's provider) is refreshed directly.
 */
export function JobAlertsCard({ userId }: { userId: string | null }) {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const turnOn = async () => {
    if (!userId || saving) return;
    setSaving(true);
    const [{ unwrapMutation }, { toast }] = await Promise.all([import("@/lib/mutationResult"), import("sonner")]);
    try {
      unwrapMutation(
        await supabase
          .from("notification_preferences")
          .upsert({ user_id: userId, ...JOB_ALERTS_ON }, { onConflict: "user_id" })
          .select("user_id"),
        { action: "turn on job alerts" },
      );
      toast(tr("home.fj.alertsOn"));
      await queryClient.invalidateQueries({ queryKey: ["home", "first-job-state"] });
    } catch (err) {
      console.error("[JobAlertsCard] could not turn on job alerts:", err);
      toast.error(tr("home.fj.alertsFailed"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section aria-label={tr("home.fj.alertsAria")} data-job-alerts-card="" className="liquid-glass p-card flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span className="flex-1 min-w-0">
          <span className="block text-ds-15 font-semibold text-foreground">{tr("home.fj.alertsTitle")}</span>
          <span className="block text-ds-13 text-muted-foreground">{tr("home.fj.alertsBody")}</span>
        </span>
        <Button type="button" variant="primary" size="sm" disabled={!userId || saving} onClick={() => void turnOn()} className="shrink-0 px-5 text-ds-15 font-semibold">
          {tr("home.fj.turnOn")}
        </Button>
      </div>
      <Button type="button" variant="link" size="sm" onClick={() => navigate(JOB_ALERTS_PATH)} className="self-start px-0 text-ds-13">
        {tr("home.fj.moreSettings")}
      </Button>
    </section>
  );
}
