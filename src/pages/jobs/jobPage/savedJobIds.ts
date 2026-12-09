import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

/** The viewer's saved job ids: the same read Browse's saved list makes (useDashboardSideQueries), for the job page's
 *  Save bookmark (FTU-0359). Its own module so page specs can stub the read. */
export async function fetchSavedJobIds(userId: string): Promise<string[]> {
  const data = unwrap(await supabase.from("saved_jobs").select("job_id").eq("user_id", userId));
  return (data ?? []).map((d: { job_id: string }) => d.job_id);
}
