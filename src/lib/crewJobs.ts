/**
 * The crew jobs a member is on (PRO-04, audit 12-27). A crew job has no single Helpr (jobs.helper_id is null), so a read
 * of "jobs I worked" by helper_id alone misses it. Money (useProfileEarnings), the Work record and the year in review
 * each read this list BESIDE the member's own jobs and ask for these only when there are any.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

/** Job ids on the member's crew roster. Throws on a failed read. */
export async function fetchCrewJobIds(userId: string): Promise<string[]> {
  const rows = unwrap(await supabase.from("group_job_helpers").select("job_id").eq("helper_id", userId)) ?? [];
  return [...new Set(rows.map((r) => r.job_id).filter(Boolean))];
}
