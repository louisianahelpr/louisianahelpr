import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { takeHomeFirstJobPrefetch } from "./homePrefetchTake";
import { PAID_OR_NO_CHECKOUT } from "@/lib/neverPaidStatuses";

// Apart from FirstJobHome.tsx (land #5160, Q178): every member's Home asks this, and only a new member's draws those
// cards, which load in the new-member chunk (NewMemberHome.tsx) and not on /home's critical path.

interface FirstJobState {
  /** No job history at all (never applied, posted, or worked one): the "first job" Home shows. */
  isNew: boolean;
  /** The job-match alerts are off on both channels (the alerts card shows only then). */
  alertsOff: boolean;
}

/**
 * Board 189 (spec v2 §9.35, "New Helpr Home"): is this member still before
 * their first job? Every account can do jobs (never role-based), so this is
 * about history, not a role. Unknown while loading or on a failed read: the
 * Home then shows its normal cards (null).
 *
 * A3-C20 (app audit 2026-10-29): "never applied" alone put "Get your first
 * job" at the top of Home for a poster with 366 jobs. A member is new only
 * with NO job history: no application, and no job they posted or were hired
 * on (a direct offer has no application). RLS lets a member count both sides
 * of their own jobs ("Users can view their own jobs").
 */
export function useFirstJobState(userId: string | undefined): FirstJobState | null {
  const { data } = useQuery({
    queryKey: ["home", "first-job-state", userId],
    enabled: !!userId,
    queryFn: async () => {
      // The entry already asked these three on a cold load of /home (src/boot/homePrefetch.ts): taken once.
      const pre = await takeHomeFirstJobPrefetch(userId!);
      if (pre) return firstJobState(pre.appCount, pre.jobCount, pre.prefs);
      // Independent reads, asked together (they ran one after another: three round trips before Home's first card).
      const [apps, mine, prefsRead] = await Promise.all([
        supabase.from("applications").select("id", { count: "exact", head: true }).eq("helper_id", userId!),
        supabase
          .from("jobs")
          .select("id", { count: "exact", head: true })
          // FTU-0079: a posted job whose money never landed (abandoned checkout) is not job history.
          .or(`and(customer_id.eq.${userId},or(${PAID_OR_NO_CHECKOUT})),helper_id.eq.${userId}`),
        supabase.from("notification_preferences").select("job_matches, email_job_matches").eq("user_id", userId!).maybeSingle(),
      ]);
      // A head-only count: unwrap() throws the read error (Q1182) and hands back the count.
      const appCount = unwrap({ data: apps.count, error: apps.error, status: apps.status });
      const jobCount = unwrap({ data: mine.count, error: mine.error, status: mine.status });
      return firstJobState(appCount, jobCount, unwrap(prefsRead));
    },
  });
  return data ?? null;
}

function firstJobState(
  appCount: number | null,
  jobCount: number | null,
  prefs: { job_matches?: boolean | null; email_job_matches?: boolean | null } | null,
): FirstJobState {
  return {
    isNew: (appCount ?? 0) === 0 && (jobCount ?? 0) === 0,
    alertsOff: !!prefs && prefs.job_matches === false && prefs.email_job_matches === false,
  };
}
