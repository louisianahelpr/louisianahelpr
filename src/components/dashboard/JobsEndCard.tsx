import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import { GuestAlertsButton } from "@/components/dashboard/GuestEmptyStateActions";
import { OwnOpenJobsNote } from "@/components/dashboard/OwnOpenJobsNote";

type AlertPrefs = { job_matches?: boolean | null; push_enabled?: boolean | null } | null;

/**
 * What the end of the Jobs list says (walk 12-1, jobs-helpr #12). Two things it got wrong:
 *
 *  - "Turn on alerts" showed to a member whose job alerts were already on, so the card asked for something done.
 *    It now hides once the member's own saved row says job alerts AND push are on. Signed out, still loading, a
 *    failed read or no saved row all keep the button: we never hide it on a guess.
 *  - Under a search or a filter the line still read "That's every open job for now.", which is not true of a
 *    narrowed list. A narrowed list takes the shared line ("That's everything for now." / "...nearby.").
 */
export function jobsEndCardSays(o: { nearby: boolean; narrowed: boolean; signedIn: boolean; prefs: AlertPrefs | undefined }): { title: string; showAlerts: boolean } {
  const alertsOn = o.signedIn && o.prefs?.job_matches === true && o.prefs?.push_enabled === true;
  const title = o.narrowed
    ? o.nearby
      ? wordInLang("jh.end.everythingNear", "That's everything nearby.")
      : wordInLang("jh.end.everything", "That's everything for now.")
    : o.nearby
      ? wordInLang("jh.end.allJobsNear", "That's every open job near you.")
      : wordInLang("jh.end.allJobs", "That's every open job for now.");
  return { title, showAlerts: !alertsOn };
}

const alertsKey = (userId: string | undefined) => ["jobs-end-alert-prefs", userId] as const;

/** The member's own two alert switches, read once for the list's end and the empty list (JFI-19). */
export function useJobAlertPrefs(userId: string | undefined) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: alertsKey(userId),
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<AlertPrefs> =>
      unwrap(await supabase.from("notification_preferences").select("job_matches, push_enabled").eq("user_id", userId!).maybeSingle()) ?? null,
  });
  return { prefs: data, refresh: () => qc.invalidateQueries({ queryKey: alertsKey(userId) }) };
}

/**
 * The end of a member's Jobs list. It mounts only at the end of a list, so its one small read is never on a longer first
 * screen. D-053 (owner 12-22): the same quiet end the signed-out list has (GuestListEnd), one "Get job alerts" button
 * and nothing around it. "Widen to 25 mi" stays above it as a plain link while a distance narrows the list. A member
 * whose alerts are already on has no button to press, so they get one grey line instead.
 * Guard: src/test/jobsEndCardAlertsAlreadyOn.test.tsx.
 */
export function JobsEndCard({ userId, nearby, narrowed, onWiden, widenLabel, onAlerts }: {
  userId: string | undefined;
  /** A distance that ran (filters.nearbyApplied). */
  nearby: boolean;
  /** A search or any filter besides the distance is on. */
  narrowed: boolean;
  onWiden?: () => void;
  widenLabel?: string;
  onAlerts: () => Promise<void>;
}) {
  const { prefs, refresh } = useJobAlertPrefs(userId);
  const says = jobsEndCardSays({ nearby, narrowed, signedIn: !!userId, prefs });
  const alerts = () => void onAlerts().then(refresh);
  return (
    <div data-testid="browse-end-card" className="flex flex-col items-center gap-2 px-4 pb-6 pt-8 text-center">
      {/* JOB-018: Browse leaves out the viewer's own jobs, so a new poster scrolling to check theirs went live never
          found it and was never told why. The note reads its own count and hides at 0 (and signed out). */}
      <OwnOpenJobsNote userId={userId} />
      {onWiden && (
        <Button type="button" variant="link" size="sm" onClick={onWiden}>
          {widenLabel}
        </Button>
      )}
      {says.showAlerts ? <GuestAlertsButton onNotify={alerts} /> : <p className="text-ds-14 text-muted-foreground">{says.title}</p>}
    </div>
  );
}
